"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { loginParticipant, readPortalSession } from "@/lib/participant-identity"
import {
  FESTIVAL_CATEGORIAS,
  FESTIVAL_NOMBRE_DEFAULT,
  getCategoria,
  getFestivalConfig,
  leerPuntajes,
  listCalificacionesDelJuez,
  listFestivalParticipantes,
  juezDesdeIdentity,
  maximoCategoria,
  saveCalificacion,
  sumarPuntajes,
  type FestivalCategoriaId,
  type FestivalJuez,
  type FestivalParticipante,
} from "@/lib/festival-univalluno"
import { formatNombre } from "@/lib/utils"
import { ArrowLeft, Check, Loader2, MicVocal } from "lucide-react"

type Gate = "cargando" | "sin_sesion" | "no_juez" | "error" | "listo"

type Draft = Record<string, string>

function GateMessage({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 text-white">
      <div className="max-w-md rounded-3xl border border-white/10 bg-white/5 p-6 text-center">
        <MicVocal className="mx-auto mb-3 h-8 w-8 text-amber-300" />
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-zinc-300">{body}</p>
        <Button asChild className="mt-5 rounded-full bg-amber-400 text-zinc-950 hover:bg-amber-300">
          <Link href="/">Volver al inicio</Link>
        </Button>
      </div>
    </div>
  )
}

export default function CalificarFestivalPage() {
  const [gate, setGate] = useState<Gate>("cargando")
  const [error, setError] = useState("")
  const [juez, setJuez] = useState<FestivalJuez | null>(null)
  const [festivalNombre, setFestivalNombre] = useState(FESTIVAL_NOMBRE_DEFAULT)
  const [participantes, setParticipantes] = useState<FestivalParticipante[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [saved, setSaved] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<Record<string, "idle" | "saving" | "saved" | "error">>({})
  const [categoriaActiva, setCategoriaActiva] = useState<FestivalCategoriaId>("interprete_solista_femenino")
  const [search, setSearch] = useState("")

  useEffect(() => {
    let cancelled = false
    async function load() {
      const session = readPortalSession()
      if (!session) {
        setGate("sin_sesion")
        return
      }
      try {
        const identity = await loginParticipant(session.documento, session.correo)
        const juezActual = juezDesdeIdentity(identity)
        if (!juezActual) {
          if (!cancelled) setGate("no_juez")
          return
        }
        const [config, roster, calificaciones] = await Promise.all([
          getFestivalConfig(),
          listFestivalParticipantes(),
          listCalificacionesDelJuez(juezActual.id),
        ])
        if (cancelled) return
        const assigned = roster.filter((item) => item.categoria)
        const nextDrafts: Record<string, Draft> = {}
        const nextSaved: Record<string, string> = {}
        for (const participante of assigned) {
          const propia = calificaciones.find(
            (item) => item.participanteId === participante.userId && item.categoria === participante.categoria,
          )
          const draft: Draft = {}
          for (const criterio of getCategoria(participante.categoria as FestivalCategoriaId).criterios) {
            const value = propia?.puntajes[criterio.id]
            draft[criterio.id] = value === undefined ? "" : String(value)
          }
          nextDrafts[participante.userId] = draft
          nextSaved[participante.userId] = JSON.stringify(draft)
        }
        setJuez(juezActual)
        setFestivalNombre(config?.nombre || FESTIVAL_NOMBRE_DEFAULT)
        setParticipantes(assigned)
        setDrafts(nextDrafts)
        setSaved(nextSaved)
        const firstWithPeople = FESTIVAL_CATEGORIAS.find((categoria) =>
          assigned.some((item) => item.categoria === categoria.id),
        )
        if (firstWithPeople) setCategoriaActiva(firstWithPeople.id)
        setGate("listo")
      } catch (err) {
        console.error("[Calificar] Error abriendo la hoja:", err)
        if (!cancelled) {
          setError("No se pudo abrir tu hoja de calificación. Vuelve a entrar desde el inicio.")
          setGate("error")
        }
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  const deCategoria = useMemo(() => {
    const term = search.trim().toLowerCase()
    return participantes.filter((item) => {
      if (item.categoria !== categoriaActiva) return false
      if (!term) return true
      return `${item.nombres} ${item.cancion}`.toLowerCase().includes(term)
    })
  }, [participantes, categoriaActiva, search])

  const progreso = useMemo(() => {
    const todos = participantes.filter((item) => item.categoria === categoriaActiva)
    const completos = todos.filter((item) => leerPuntajes(categoriaActiva, drafts[item.userId] || {})).length
    return { completos, total: todos.length }
  }, [participantes, categoriaActiva, drafts])

  function updateDraft(userId: string, criterioId: string, value: string, max: number) {
    const digits = value.replace(/\D/g, "")
    const next = digits === "" ? "" : String(Math.min(max, Number(digits)))
    setDrafts((prev) => ({
      ...prev,
      [userId]: { ...(prev[userId] || {}), [criterioId]: next },
    }))
    setStatus((prev) => ({ ...prev, [userId]: "idle" }))
  }

  async function guardarParticipante(participante: FestivalParticipante) {
    if (!juez || !participante.categoria) return
    const draft = drafts[participante.userId] || {}
    const puntajes = leerPuntajes(participante.categoria, draft)
    if (!puntajes) return
    if (JSON.stringify(draft) === saved[participante.userId]) {
      setStatus((prev) => ({ ...prev, [participante.userId]: "saved" }))
      return
    }
    setStatus((prev) => ({ ...prev, [participante.userId]: "saving" }))
    try {
      await saveCalificacion({ juez, participante, puntajes })
      setSaved((prev) => ({ ...prev, [participante.userId]: JSON.stringify(draft) }))
      setStatus((prev) => ({ ...prev, [participante.userId]: "saved" }))
    } catch (err) {
      console.error("[Calificar] Error guardando puntaje:", err)
      setStatus((prev) => ({ ...prev, [participante.userId]: "error" }))
    }
  }

  async function guardarCategoria() {
    const todos = participantes.filter((item) => item.categoria === categoriaActiva)
    for (const participante of todos) {
      await guardarParticipante(participante)
    }
  }

  if (gate === "cargando") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-300">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        Abriendo hoja de calificación...
      </div>
    )
  }

  if (gate === "sin_sesion") {
    return (
      <GateMessage
        title="Entra como juez"
        body="La calificación se abre desde la página principal, con el usuario que creaste. Solo aparece si en Usuarios te dieron permiso de juez."
      />
    )
  }

  if (gate === "no_juez") {
    return (
      <GateMessage
        title="Este usuario no puede calificar"
        body="Tu cuenta no tiene el permiso de juez. Pide que lo activen en la página de Usuarios y vuelve a entrar desde el inicio."
      />
    )
  }

  if (gate === "error" || !juez) {
    return <GateMessage title="No se pudo abrir la calificación" body={error || "Intenta entrar de nuevo desde el inicio."} />
  }

  const categoria = getCategoria(categoriaActiva)

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
        <div className="mb-6 flex items-start justify-between gap-3">
          <div>
            <Link href="/" className="inline-flex items-center text-sm text-zinc-400 hover:text-white">
              <ArrowLeft className="mr-1 h-4 w-4" />
              Inicio
            </Link>
            <p className="mt-3 text-xs font-medium uppercase tracking-wide text-amber-300">Hoja de calificación</p>
            <h1 className="text-2xl font-bold sm:text-3xl">{festivalNombre}</h1>
            <p className="mt-1 text-sm text-zinc-400">Juez: {formatNombre(juez.nombres)}</p>
          </div>
          <div className="rounded-2xl border border-amber-300/30 bg-amber-400/10 px-3 py-2 text-right">
            <p className="text-lg font-bold text-amber-200">
              {progreso.completos}/{progreso.total}
            </p>
            <p className="text-[11px] text-amber-100/70">calificados</p>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          {FESTIVAL_CATEGORIAS.map((item) => {
            const count = participantes.filter((participante) => participante.categoria === item.id).length
            const active = item.id === categoriaActiva
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategoriaActiva(item.id)}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                  active ? "bg-amber-400 text-zinc-950" : "bg-white/10 text-zinc-200"
                }`}
              >
                {item.nombre} ({count})
              </button>
            )
          })}
        </div>

        <div className="mb-4 rounded-2xl border border-white/10 bg-white/5 p-3 text-sm text-zinc-300">
          {categoria.criterios.map((criterio) => (
            <p key={criterio.id}>
              {criterio.nombre}: máx. {criterio.max} · {criterio.detalle}
            </p>
          ))}
          <p className="mt-1 font-medium text-amber-200">Total {maximoCategoria(categoria.id)} puntos</p>
        </div>

        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar participante o canción"
            className="border-white/15 bg-zinc-900 text-white placeholder:text-zinc-500"
          />
          <Button type="button" variant="outline" className="border-white/20 bg-transparent text-white hover:bg-white/10" onClick={guardarCategoria}>
            Guardar esta categoría
          </Button>
        </div>

        {deCategoria.length === 0 ? (
          <p className="rounded-2xl border border-white/10 bg-white/5 p-6 text-center text-sm text-zinc-400">
            No hay participantes en {categoria.nombre}.
          </p>
        ) : (
          <div className="space-y-3">
            {deCategoria.map((participante, index) => {
              const draft = drafts[participante.userId] || {}
              const puntajes = leerPuntajes(categoriaActiva, draft)
              const total = puntajes ? sumarPuntajes(puntajes) : null
              const rowStatus = status[participante.userId] || "idle"
              const dirty = JSON.stringify(draft) !== (saved[participante.userId] || "")
              return (
                <article key={participante.userId} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-zinc-500">{index + 1}</p>
                      <h2 className="text-base font-semibold">
                        {formatNombre(participante.nombres)}
                        {participante.cancion ? ` / ${participante.cancion}` : ""}
                      </h2>
                    </div>
                    <p className="text-right text-xl font-bold text-amber-300">
                      {total === null ? "—" : total}
                      <span className="text-sm font-medium text-zinc-500"> / {maximoCategoria(categoriaActiva)}</span>
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {categoria.criterios.map((criterio) => (
                      <label key={criterio.id} className="space-y-1">
                        <span className="block text-xs text-zinc-300">
                          {criterio.nombre}
                          <span className="text-zinc-500"> / {criterio.max}</span>
                        </span>
                        <Input
                          inputMode="numeric"
                          value={draft[criterio.id] ?? ""}
                          onChange={(event) =>
                            updateDraft(participante.userId, criterio.id, event.target.value, criterio.max)
                          }
                          className="border-white/15 bg-zinc-900 text-center text-lg text-white"
                          aria-label={`${criterio.nombre} de ${participante.nombres}`}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <p className="text-xs text-zinc-400">
                      {rowStatus === "saving" && "Guardando..."}
                      {rowStatus === "error" && "No se pudo guardar"}
                      {rowStatus !== "saving" && rowStatus !== "error" && !puntajes && "Completa todos los criterios"}
                      {rowStatus !== "saving" && rowStatus !== "error" && puntajes && dirty && "Sin guardar"}
                      {rowStatus !== "saving" && rowStatus !== "error" && puntajes && !dirty && "Guardado"}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!puntajes || rowStatus === "saving"}
                      onClick={() => guardarParticipante(participante)}
                      className="rounded-full bg-amber-400 text-zinc-950 hover:bg-amber-300"
                    >
                      {rowStatus === "saved" && !dirty ? <Check className="mr-1 h-4 w-4" /> : null}
                      Guardar
                    </Button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
