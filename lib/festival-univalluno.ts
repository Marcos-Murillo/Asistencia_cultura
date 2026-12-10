import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Firestore,
  type WriteBatch,
} from "firebase/firestore"
import { getFirestoreForArea, type Area } from "./firebase-config"
import type { PortalIdentity } from "./participant-identity"

export const FESTIVAL_AREA: Area = "cultura"
export const FESTIVAL_NOMBRE_DEFAULT = "XVIII Encuentro Univalluno de la Canción"

const CONFIG_COLLECTION = "festival_univalluno_config"
const CONFIG_DOC = "actual"
const PARTICIPANTES_COLLECTION = "festival_univalluno_participantes"
const CALIFICACIONES_COLLECTION = "festival_univalluno_calificaciones"
const USERS_COLLECTION = "user_profiles"

export type FestivalCategoriaId =
  | "interprete_solista_femenino"
  | "interprete_solista_masculino"
  | "cancion_inedita"

export interface FestivalCriterio {
  id: string
  nombre: string
  detalle: string
  max: number
}

export interface FestivalCategoria {
  id: FestivalCategoriaId
  nombre: string
  criterios: FestivalCriterio[]
}

const CRITERIOS_SOLISTA: FestivalCriterio[] = [
  { id: "afinacion", nombre: "Afinación", detalle: "Afinación", max: 30 },
  { id: "interpretacion_vocal", nombre: "Interpretación vocal", detalle: "Interpretación vocal", max: 30 },
  { id: "ritmo", nombre: "Ritmo", detalle: "Ritmo", max: 25 },
  {
    id: "puesta_en_escena",
    nombre: "Puesta en escena",
    detalle: "Puesta en escena o manejo de escenario",
    max: 15,
  },
]

const CRITERIOS_INEDITAS: FestivalCriterio[] = [
  {
    id: "composicion_literaria",
    nombre: "Composición literaria",
    detalle: "Letra, calidad del lenguaje, mensaje",
    max: 40,
  },
  {
    id: "composicion_musical",
    nombre: "Composición musical",
    detalle: "Armonía, melodía y estructura",
    max: 35,
  },
  { id: "interpretacion_vocal", nombre: "Interpretación vocal", detalle: "Interpretación vocal", max: 25 },
]

/** Parámetros de la hoja de calificación del Encuentro Univalluno de la Canción. */
export const FESTIVAL_CATEGORIAS: FestivalCategoria[] = [
  {
    id: "interprete_solista_femenino",
    nombre: "Intérprete solista femenino",
    criterios: CRITERIOS_SOLISTA,
  },
  {
    id: "interprete_solista_masculino",
    nombre: "Intérprete solista masculino",
    criterios: CRITERIOS_SOLISTA,
  },
  {
    id: "cancion_inedita",
    nombre: "Canción inédita",
    criterios: CRITERIOS_INEDITAS,
  },
]

export const FESTIVAL_RUBRICAS: Array<{ id: string; nombre: string; criterios: FestivalCriterio[] }> = [
  { id: "solista", nombre: "Intérprete solista, femenino y masculino", criterios: CRITERIOS_SOLISTA },
  { id: "inedita", nombre: "Canción inédita", criterios: CRITERIOS_INEDITAS },
]

export function getCategoria(id: FestivalCategoriaId): FestivalCategoria {
  const categoria = FESTIVAL_CATEGORIAS.find((item) => item.id === id)
  if (!categoria) throw new Error("Categoría de festival desconocida")
  return categoria
}

export function maximoCategoria(id: FestivalCategoriaId): number {
  return getCategoria(id).criterios.reduce((sum, criterio) => sum + criterio.max, 0)
}

export interface FestivalConfig {
  nombre: string
  convocatoriaId: string
  convocatoriaNombre: string
}

export interface FestivalParticipante {
  userId: string
  nombres: string
  cancion: string
  categoria: FestivalCategoriaId | ""
  genero?: string
  convocatoriaId: string
  orden: number
}

export interface FestivalCalificacion {
  id: string
  juezId: string
  juezNombre: string
  participanteId: string
  participanteNombre: string
  cancion: string
  categoria: FestivalCategoriaId
  puntajes: Record<string, number>
  total: number
}

export interface FestivalJuez {
  id: string
  nombres: string
  area: Area
}

export interface FestivalResultado {
  userId: string
  nombres: string
  cancion: string
  categoria: FestivalCategoriaId
  orden: number
  jueces: string[]
  promedioTotal: number
  promedios: Record<string, number>
}

const SONG_HINTS = [
  "canción",
  "cancion",
  "obra",
  "tema musical",
  "título de la",
  "titulo de la",
  "nombre de la canción",
  "nombre de la cancion",
]

/** El formulario a veces guarda la opción como "código<tab>título<tab>artista". */
export function limpiarCancion(value: string): string {
  const firstLine = value.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || ""
  const tabParts = firstLine.split("\t").map((part) => part.trim()).filter(Boolean)
  if (tabParts.length >= 2 && /^\d+$/.test(tabParts[0])) {
    return tabParts.slice(1).join(" — ")
  }
  return firstLine.replace(/\s+/g, " ").trim()
}

export function cancionDesdeRespuestas(
  response?: { answers: Array<{ label: string; text?: string; selected?: string[] }> } | null,
): string {
  if (!response) return ""
  for (const answer of response.answers) {
    const label = answer.label.toLowerCase()
    if (!SONG_HINTS.some((hint) => label.includes(hint))) continue
    const value = limpiarCancion(answer.text || answer.selected?.join("\n") || "")
    if (value) return value
  }
  return ""
}

export function leerPuntajes(
  categoria: FestivalCategoriaId,
  draft: Record<string, string>,
): Record<string, number> | null {
  const out: Record<string, number> = {}
  for (const criterio of getCategoria(categoria).criterios) {
    const raw = (draft[criterio.id] ?? "").trim()
    if (!/^\d+$/.test(raw)) return null
    const value = Number(raw)
    if (value > criterio.max) return null
    out[criterio.id] = value
  }
  return out
}

export function sumarPuntajes(puntajes: Record<string, number>): number {
  return Object.values(puntajes).reduce((sum, value) => sum + value, 0)
}

export function identityEsJuez(identity: PortalIdentity): boolean {
  return Boolean(identity.cultura?.esJuez || identity.deporte?.esJuez || identity.profile.esJuez)
}

export function juezDesdeIdentity(identity: PortalIdentity): FestivalJuez | null {
  if (identity.cultura?.esJuez) {
    return { id: identity.cultura.id, nombres: identity.cultura.nombres, area: "cultura" }
  }
  if (identity.deporte?.esJuez) {
    return { id: identity.deporte.id, nombres: identity.deporte.nombres, area: "deporte" }
  }
  if (identity.profile.esJuez) {
    return { id: identity.profile.id, nombres: identity.profile.nombres, area: identity.profile.area }
  }
  return null
}

function asCategoria(value: unknown, genero?: unknown): FestivalCategoriaId | "" {
  if (
    value === "interprete_solista_femenino" ||
    value === "interprete_solista_masculino" ||
    value === "cancion_inedita"
  ) {
    return value
  }
  if (value === "interprete_solista") {
    const sexo = String(genero || "").toUpperCase()
    if (sexo === "MUJER") return "interprete_solista_femenino"
    if (sexo === "HOMBRE") return "interprete_solista_masculino"
  }
  return ""
}

function calificacionDocId(juezId: string, participanteId: string, categoria: FestivalCategoriaId): string {
  return `${juezId}__${participanteId}__${categoria}`.replace(/\//g, "_")
}

async function commitOps(db: Firestore, ops: Array<(batch: WriteBatch) => void>) {
  const size = 400
  for (let index = 0; index < ops.length; index += size) {
    const batch = writeBatch(db)
    for (const op of ops.slice(index, index + size)) op(batch)
    await batch.commit()
  }
}

export async function getFestivalConfig(): Promise<FestivalConfig | null> {
  const db = getFirestoreForArea(FESTIVAL_AREA)
  const snap = await getDocs(collection(db, CONFIG_COLLECTION))
  const current = snap.docs.find((item) => item.id === CONFIG_DOC)
  if (!current) return null
  const data = current.data()
  return {
    nombre: String(data.nombre || FESTIVAL_NOMBRE_DEFAULT),
    convocatoriaId: String(data.convocatoriaId || ""),
    convocatoriaNombre: String(data.convocatoriaNombre || ""),
  }
}

export async function listFestivalParticipantes(): Promise<FestivalParticipante[]> {
  const db = getFirestoreForArea(FESTIVAL_AREA)
  const snap = await getDocs(collection(db, PARTICIPANTES_COLLECTION))
  return snap.docs
    .map((item) => {
      const data = item.data()
      return {
        userId: String(data.userId || item.id),
        nombres: String(data.nombres || "Sin nombre"),
        cancion: String(data.cancion || ""),
        genero: String(data.genero || ""),
        categoria: asCategoria(data.categoria, data.genero),
        convocatoriaId: String(data.convocatoriaId || ""),
        orden: Number(data.orden ?? 0),
      }
    })
    .sort((a, b) => a.orden - b.orden || a.nombres.localeCompare(b.nombres, "es"))
}

export async function saveFestivalRoster(input: {
  nombre: string
  convocatoriaId: string
  convocatoriaNombre: string
  participantes: Array<Omit<FestivalParticipante, "convocatoriaId" | "orden"> & { orden?: number }>
}): Promise<void> {
  const db = getFirestoreForArea(FESTIVAL_AREA)
  await setDoc(doc(db, CONFIG_COLLECTION, CONFIG_DOC), {
    nombre: input.nombre.trim() || FESTIVAL_NOMBRE_DEFAULT,
    convocatoriaId: input.convocatoriaId,
    convocatoriaNombre: input.convocatoriaNombre,
    updatedAt: serverTimestamp(),
  })

  const existing = await getDocs(collection(db, PARTICIPANTES_COLLECTION))
  const keep = new Set(input.participantes.map((item) => item.userId))
  const ops: Array<(batch: WriteBatch) => void> = []

  for (const item of existing.docs) {
    if (!keep.has(item.id)) {
      ops.push((batch) => batch.delete(item.ref))
    }
  }

  input.participantes.forEach((participante, index) => {
    ops.push((batch) =>
      batch.set(doc(db, PARTICIPANTES_COLLECTION, participante.userId), {
        userId: participante.userId,
        nombres: participante.nombres,
        cancion: participante.cancion.trim(),
        categoria: participante.categoria,
        genero: participante.genero || "",
        convocatoriaId: input.convocatoriaId,
        orden: index,
        updatedAt: serverTimestamp(),
      }),
    )
  })

  await commitOps(db, ops)
}

export async function listCalificacionesDelJuez(juezId: string): Promise<FestivalCalificacion[]> {
  const db = getFirestoreForArea(FESTIVAL_AREA)
  const snap = await getDocs(query(collection(db, CALIFICACIONES_COLLECTION), where("juezId", "==", juezId)))
  return snap.docs.flatMap((item) => {
    const parsed = parseCalificacion(item.id, item.data())
    return parsed ? [parsed] : []
  })
}

export async function listCalificacionesFestival(): Promise<FestivalCalificacion[]> {
  const db = getFirestoreForArea(FESTIVAL_AREA)
  const snap = await getDocs(collection(db, CALIFICACIONES_COLLECTION))
  return snap.docs.flatMap((item) => {
    const parsed = parseCalificacion(item.id, item.data())
    return parsed ? [parsed] : []
  })
}

function parseCalificacion(id: string, data: Record<string, unknown>): FestivalCalificacion | null {
  const categoria = asCategoria(data.categoria)
  if (!categoria) return null
  const puntajesRaw = (data.puntajes || {}) as Record<string, unknown>
  const puntajes: Record<string, number> = {}
  for (const criterio of getCategoria(categoria).criterios) {
    const value = Number(puntajesRaw[criterio.id])
    if (Number.isFinite(value)) puntajes[criterio.id] = value
  }
  return {
    id,
    juezId: String(data.juezId || ""),
    juezNombre: String(data.juezNombre || "Juez"),
    participanteId: String(data.participanteId || ""),
    participanteNombre: String(data.participanteNombre || ""),
    cancion: String(data.cancion || ""),
    categoria,
    puntajes,
    total: Number(data.total ?? sumarPuntajes(puntajes)),
  }
}

export async function saveCalificacion(input: {
  juez: FestivalJuez
  participante: FestivalParticipante
  puntajes: Record<string, number>
}): Promise<void> {
  if (!input.participante.categoria) throw new Error("El participante no tiene categoría")
  const categoria = input.participante.categoria
  const puntajes = leerPuntajes(
    categoria,
    Object.fromEntries(Object.entries(input.puntajes).map(([key, value]) => [key, String(value)])),
  )
  if (!puntajes) throw new Error("Completa todos los criterios dentro del puntaje máximo")

  const db = getFirestoreForArea(FESTIVAL_AREA)
  const id = calificacionDocId(input.juez.id, input.participante.userId, categoria)
  await setDoc(doc(db, CALIFICACIONES_COLLECTION, id), {
    juezId: input.juez.id,
    juezNombre: input.juez.nombres,
    juezArea: input.juez.area,
    participanteId: input.participante.userId,
    participanteNombre: input.participante.nombres,
    cancion: input.participante.cancion,
    categoria,
    puntajes,
    total: sumarPuntajes(puntajes),
    updatedAt: serverTimestamp(),
  })
}

export async function listJuecesFestival(): Promise<FestivalJuez[]> {
  const areas: Area[] = ["cultura", "deporte"]
  const groups = await Promise.all(
    areas.map(async (area) => {
      const db = getFirestoreForArea(area)
      const snap = await getDocs(query(collection(db, USERS_COLLECTION), where("esJuez", "==", true)))
      return snap.docs.map((item) => ({
        id: item.id,
        nombres: String(item.data().nombres || "Juez"),
        area,
      }))
    }),
  )
  const seen = new Set<string>()
  const jueces: FestivalJuez[] = []
  for (const juez of groups.flat()) {
    const key = `${juez.area}:${juez.id}`
    if (seen.has(key)) continue
    seen.add(key)
    jueces.push(juez)
  }
  return jueces.sort((a, b) => a.nombres.localeCompare(b.nombres, "es"))
}

export function resumirResultados(
  participantes: FestivalParticipante[],
  calificaciones: FestivalCalificacion[],
): FestivalResultado[] {
  return participantes
    .filter((participante): participante is FestivalParticipante & { categoria: FestivalCategoriaId } =>
      Boolean(participante.categoria),
    )
    .map((participante) => {
      const propias = calificaciones.filter(
        (item) => item.participanteId === participante.userId && item.categoria === participante.categoria,
      )
      const criterios = getCategoria(participante.categoria).criterios
      const promedios: Record<string, number> = {}
      for (const criterio of criterios) {
        if (propias.length === 0) {
          promedios[criterio.id] = 0
          continue
        }
        const sum = propias.reduce((total, item) => total + (item.puntajes[criterio.id] || 0), 0)
        promedios[criterio.id] = Math.round((sum / propias.length) * 10) / 10
      }
      const promedioTotal =
        propias.length === 0
          ? 0
          : Math.round((propias.reduce((total, item) => total + item.total, 0) / propias.length) * 10) / 10
      return {
        userId: participante.userId,
        nombres: participante.nombres,
        cancion: participante.cancion,
        categoria: participante.categoria,
        orden: participante.orden,
        jueces: propias.map((item) => item.juezNombre),
        promedioTotal,
        promedios,
      }
    })
}
