"use client"

import { useEffect, useMemo, useState } from "react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Combobox } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { getAllEvents, getEventAttendeesRouter, getEventFormResponsesByEvent } from "@/lib/db-router"
import {
  FESTIVAL_AREA,
  FESTIVAL_CATEGORIAS,
  FESTIVAL_NOMBRE_DEFAULT,
  FESTIVAL_RUBRICAS,
  cancionDesdeRespuestas,
  limpiarCancion,
  getCategoria,
  getFestivalConfig,
  listCalificacionesFestival,
  listFestivalParticipantes,
  listJuecesFestival,
  maximoCategoria,
  resumirResultados,
  saveFestivalRoster,
  type FestivalCalificacion,
  type FestivalCategoriaId,
  type FestivalJuez,
  type FestivalResultado,
} from "@/lib/festival-univalluno"
import type { Event } from "@/lib/types"
import { formatNombre } from "@/lib/utils"
import { AlertTriangle, CheckCircle, ChevronDown, ChevronUp, Loader2, MicVocal, Save, Table2, Users } from "lucide-react"

type CategoriaValor = FestivalCategoriaId | "ninguna"

type Row = {
  userId: string
  nombres: string
  cancion: string
  categoria: CategoriaValor
  genero?: string
}

function etiquetaGenero(genero?: string) {
  if (genero === "MUJER") return "Mujer"
  if (genero === "HOMBRE") return "Hombre"
  return ""
}

function categoriaLabel(value: CategoriaValor) {
  if (value === "ninguna") return "Sin categoría"
  return getCategoria(value).nombre
}

export default function FestivalUnivallunoPage() {
  const [events, setEvents] = useState<Event[]>([])
  const [nombre, setNombre] = useState(FESTIVAL_NOMBRE_DEFAULT)
  const [convocatoriaId, setConvocatoriaId] = useState("")
  const [rows, setRows] = useState<Row[]>([])
  const [search, setSearch] = useState("")
  const [listaActiva, setListaActiva] = useState<CategoriaValor>("ninguna")
  const [bulk, setBulk] = useState<CategoriaValor>("interprete_solista_femenino")
  const [loading, setLoading] = useState(true)
  const [loadingPeople, setLoadingPeople] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const [resultados, setResultados] = useState<FestivalResultado[]>([])
  const [calificaciones, setCalificaciones] = useState<FestivalCalificacion[]>([])
  const [jueces, setJueces] = useState<FestivalJuez[]>([])
  const [loadingResultados, setLoadingResultados] = useState(false)
  const [tablaAbierta, setTablaAbierta] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        setLoading(true)
        const [eventos, config, guardados] = await Promise.all([
          getAllEvents(FESTIVAL_AREA),
          getFestivalConfig(),
          listFestivalParticipantes(),
        ])
        if (cancelled) return
        setEvents(eventos)
        if (config) {
          setNombre(config.nombre)
          setConvocatoriaId(config.convocatoriaId)
          setRows(
            guardados
              .filter((item) => !config.convocatoriaId || item.convocatoriaId === config.convocatoriaId)
              .map((item) => ({
                userId: item.userId,
                nombres: item.nombres,
                cancion: limpiarCancion(item.cancion),
                categoria: item.categoria || "ninguna",
                genero: item.genero,
              })),
          )
        }
      } catch (err) {
        console.error("[Festival] Error cargando configuración:", err)
        if (!cancelled) setError("No se pudo cargar el festival ni las convocatorias.")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  const eventOptions = useMemo(
    () => events.map((event) => ({ value: event.id, label: event.nombre })),
    [events],
  )

  const listaRows = useMemo(() => {
    const term = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (row.categoria !== listaActiva) return false
      if (!term) return true
      return `${row.nombres} ${row.cancion}`.toLowerCase().includes(term)
    })
  }, [rows, search, listaActiva])

  const counts = useMemo(() => {
    const byCategory = Object.fromEntries(FESTIVAL_CATEGORIAS.map((categoria) => [categoria.id, 0])) as Record<
      FestivalCategoriaId,
      number
    >
    let ninguna = 0
    for (const row of rows) {
      if (row.categoria === "ninguna") ninguna += 1
      else byCategory[row.categoria] += 1
    }
    return { ninguna, byCategory }
  }, [rows])

  async function traerParticipantes() {
    if (!convocatoriaId) {
      setError("Elige una convocatoria para traer a los inscritos.")
      return
    }
    setError("")
    setSuccess("")
    setLoadingPeople(true)
    try {
      const [attendees, responses, guardados] = await Promise.all([
        getEventAttendeesRouter(FESTIVAL_AREA, convocatoriaId),
        getEventFormResponsesByEvent(FESTIVAL_AREA, convocatoriaId),
        listFestivalParticipantes(),
      ])
      const savedById = new Map(guardados.map((item) => [item.userId, item]))
      const localById = new Map(rows.map((row) => [row.userId, row]))
      const localIndex = new Map(rows.map((row, index) => [row.userId, index]))
      const unique = new Map<string, Row>()
      for (const attendee of attendees) {
        const saved = savedById.get(attendee.id)
        const local = localById.get(attendee.id)
        const guessed = cancionDesdeRespuestas(responses.get(attendee.id) || responses.get(String(attendee.id)))
        unique.set(attendee.id, {
          userId: attendee.id,
          nombres: attendee.nombres || "Sin nombre",
          cancion: limpiarCancion(local?.cancion || saved?.cancion || guessed),
          genero: attendee.genero || saved?.genero || local?.genero || "",
          categoria: local && local.categoria !== "ninguna" ? local.categoria : saved?.categoria || "ninguna",
        })
      }
      const ordered = Array.from(unique.values()).sort((a, b) => {
        const leftLocal = localIndex.get(a.userId)
        const rightLocal = localIndex.get(b.userId)
        if (leftLocal !== undefined && rightLocal !== undefined) return leftLocal - rightLocal
        if (leftLocal !== undefined) return -1
        if (rightLocal !== undefined) return 1
        const left = savedById.get(a.userId)?.orden ?? 100000
        const right = savedById.get(b.userId)?.orden ?? 100000
        if (left !== right) return left - right
        return a.nombres.localeCompare(b.nombres, "es")
      })
      setRows(ordered)
      setSuccess(
        ordered.length
          ? `Se trajeron ${ordered.length} inscritos. Asigna la categoría y guarda.`
          : "Esa convocatoria no tiene inscritos todavía.",
      )
    } catch (err) {
      console.error("[Festival] Error trayendo inscritos:", err)
      setError("No se pudieron traer los participantes de la convocatoria.")
    } finally {
      setLoadingPeople(false)
    }
  }

  function updateRow(userId: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((row) => (row.userId === userId ? { ...row, ...patch } : row)))
  }

  function moveWithinList(userId: string, direction: -1 | 1) {
    setRows((prev) => {
      const current = prev.find((row) => row.userId === userId)
      if (!current) return prev
      const same = prev.filter((row) => row.categoria === current.categoria)
      const index = same.findIndex((row) => row.userId === userId)
      const target = index + direction
      if (index < 0 || target < 0 || target >= same.length) return prev
      const reordered = [...same]
      const [item] = reordered.splice(index, 1)
      reordered.splice(target, 0, item)
      let cursor = 0
      return prev.map((row) => (row.categoria === current.categoria ? reordered[cursor++] : row))
    })
  }

  function aplicarCategoriaVisible() {
    const visible = new Set(listaRows.map((row) => row.userId))
    setRows((prev) => prev.map((row) => (visible.has(row.userId) ? { ...row, categoria: bulk } : row)))
  }

  async function guardar() {
    if (!convocatoriaId) {
      setError("Elige la convocatoria del festival antes de guardar.")
      return
    }
    const event = events.find((item) => item.id === convocatoriaId)
    setSaving(true)
    setError("")
    setSuccess("")
    try {
      await saveFestivalRoster({
        nombre,
        convocatoriaId,
        convocatoriaNombre: event?.nombre || "",
        participantes: rows.map((row) => ({
          userId: row.userId,
          nombres: row.nombres,
          cancion: row.cancion,
          genero: row.genero,
          categoria: row.categoria === "ninguna" ? "" : row.categoria,
        })),
      })
      setSuccess("Quedó guardada la lista del festival. Los jueces solo verán a quienes tengan categoría.")
    } catch (err) {
      console.error("[Festival] Error guardando roster:", err)
      setError("No se pudo guardar la lista del festival.")
    } finally {
      setSaving(false)
    }
  }

  async function cargarResultados() {
    setLoadingResultados(true)
    try {
      const [guardados, calificaciones, juecesActivos] = await Promise.all([
        listFestivalParticipantes(),
        listCalificacionesFestival(),
        listJuecesFestival(),
      ])
      setResultados(resumirResultados(guardados, calificaciones))
      setCalificaciones(calificaciones)
      setJueces(juecesActivos)
    } catch (err) {
      console.error("[Festival] Error cargando resultados:", err)
      setError("No se pudieron cargar los resultados.")
    } finally {
      setLoadingResultados(false)
    }
  }

  const columnasJuez = useMemo(() => {
    const map = new Map<string, string>()
    for (const juez of jueces) map.set(juez.id, juez.nombres)
    for (const item of calificaciones) {
      if (!map.has(item.juezId)) map.set(item.juezId, item.juezNombre)
    }
    return Array.from(map, ([id, nombre]) => ({ id, nombre })).sort((a, b) =>
      a.nombre.localeCompare(b.nombre, "es"),
    )
  }, [jueces, calificaciones])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 to-amber-50 text-gray-600">
        Cargando festival...
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-amber-50">
      <div className="mx-auto max-w-6xl space-y-6 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-amber-700">Cultura</p>
            <h1 className="text-3xl font-bold text-gray-900">Festival Univalluno de la Canción</h1>
            <p className="mt-1 text-gray-600">
              Elige la convocatoria, arma cada lista y edítala en su pestaña: solista femenino, solista masculino o canción inédita.
            </p>
          </div>
          <Button onClick={guardar} disabled={saving || !convocatoriaId} className="bg-amber-600 hover:bg-amber-700">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Guardar festival
          </Button>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {success && (
          <Alert className="border-green-200 bg-green-50">
            <CheckCircle className="h-4 w-4 text-green-600" />
            <AlertDescription className="text-green-800">{success}</AlertDescription>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Convocatoria y parámetros</CardTitle>
            <CardDescription>
              Los nombres salen de las convocatorias creadas en Cultura. La canción se completa aquí si el formulario no la trae.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="festival-nombre">Nombre del encuentro</Label>
                <Input id="festival-nombre" value={nombre} onChange={(event) => setNombre(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Convocatoria</Label>
                <Combobox
                  options={eventOptions}
                  value={convocatoriaId}
                  onValueChange={setConvocatoriaId}
                  placeholder="Elige una convocatoria"
                  searchPlaceholder="Buscar convocatoria..."
                  emptyText="No hay convocatorias creadas"
                />
              </div>
            </div>
            <Button type="button" variant="outline" onClick={traerParticipantes} disabled={loadingPeople || !convocatoriaId}>
              {loadingPeople ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Users className="mr-2 h-4 w-4" />}
              Traer participantes
            </Button>
            <div className="grid gap-3 md:grid-cols-2">
              {FESTIVAL_RUBRICAS.map((rubrica) => (
                <div key={rubrica.id} className="rounded-xl border bg-amber-50/60 p-3">
                  <p className="font-semibold text-gray-900">{rubrica.nombre}</p>
                  <ul className="mt-2 space-y-1 text-sm text-gray-700">
                    {rubrica.criterios.map((criterio) => (
                      <li key={criterio.id}>
                        {criterio.nombre}: máx. {criterio.max} puntos
                        <span className="text-gray-500"> · {criterio.detalle}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs font-medium text-amber-800">
                    Total {rubrica.criterios.reduce((sum, criterio) => sum + criterio.max, 0)} puntos
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Tabs defaultValue="participantes" onValueChange={(value) => value === "resultados" && cargarResultados()}>
          <TabsList>
            <TabsTrigger value="participantes">Participantes</TabsTrigger>
            <TabsTrigger value="resultados">Resultados</TabsTrigger>
          </TabsList>

          <TabsContent value="participantes" className="space-y-4">
            {rows.length === 0 ? (
              <Card>
                <CardContent className="py-10 text-center text-gray-500">
                  Trae los inscritos de una convocatoria para armar las listas.
                </CardContent>
              </Card>
            ) : (
              <Tabs value={listaActiva} onValueChange={(value) => setListaActiva(value as CategoriaValor)}>
                <TabsList className="flex h-auto flex-wrap justify-start">
                  <TabsTrigger value="ninguna">Por asignar ({counts.ninguna})</TabsTrigger>
                  {FESTIVAL_CATEGORIAS.map((categoria) => (
                    <TabsTrigger key={categoria.id} value={categoria.id}>
                      {categoria.nombre} ({counts.byCategory[categoria.id]})
                    </TabsTrigger>
                  ))}
                </TabsList>
                <div className="mt-4 flex flex-col gap-3 md:flex-row">
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar en esta lista"
                  />
                  {listaActiva === "ninguna" && (
                    <div className="flex gap-2">
                      <Select value={bulk} onValueChange={(value) => setBulk(value as CategoriaValor)}>
                        <SelectTrigger className="w-[260px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {FESTIVAL_CATEGORIAS.map((categoria) => (
                            <SelectItem key={categoria.id} value={categoria.id}>
                              {categoria.nombre}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button type="button" variant="outline" onClick={aplicarCategoriaVisible} disabled={listaRows.length === 0}>
                        Pasar a la lista
                      </Button>
                    </div>
                  )}
                </div>
                <p className="mt-3 text-sm text-gray-500">
                  {listaActiva === "ninguna"
                    ? "Estas personas todavía no están en una lista. Pásalas a solista femenino, solista masculino o canción inédita."
                    : `Puedes cambiar la canción, el orden y mover a alguien a otra lista. ${categoriaLabel(listaActiva)} usa la misma hoja de puntajes de esa categoría.`}
                </p>
                {listaRows.length === 0 ? (
                  <Card className="mt-3">
                    <CardContent className="py-8 text-center text-sm text-gray-500">No hay personas en esta lista.</CardContent>
                  </Card>
                ) : (
                  <div className="mt-3 space-y-2">
                    {listaRows.map((row) => {
                      const mismas = rows.filter((item) => item.categoria === row.categoria)
                      const index = mismas.findIndex((item) => item.userId === row.userId)
                      const sexo = etiquetaGenero(row.genero)
                      return (
                        <div key={row.userId} className="grid gap-3 rounded-xl border bg-white p-3 md:grid-cols-[auto_1fr_1fr_240px]">
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => moveWithinList(row.userId, -1)}
                              disabled={index <= 0}
                              aria-label="Subir"
                            >
                              <ChevronUp className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => moveWithinList(row.userId, 1)}
                              disabled={index === mismas.length - 1}
                              aria-label="Bajar"
                            >
                              <ChevronDown className="h-4 w-4" />
                            </Button>
                          </div>
                          <div>
                            <p className="font-medium text-gray-900">{formatNombre(row.nombres)}</p>
                            <p className="text-xs text-gray-500">
                              Orden {index + 1}
                              {sexo ? ` · ${sexo}` : ""}
                            </p>
                          </div>
                          <Input
                            value={row.cancion}
                            onChange={(event) => updateRow(row.userId, { cancion: event.target.value })}
                            placeholder="Nombre de la canción"
                            aria-label={`Canción de ${row.nombres}`}
                          />
                          <Select
                            value={row.categoria}
                            onValueChange={(value) => updateRow(row.userId, { categoria: value as CategoriaValor })}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Lista" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="ninguna">Quitar de la lista</SelectItem>
                              {FESTIVAL_CATEGORIAS.map((categoria) => (
                                <SelectItem key={categoria.id} value={categoria.id}>
                                  {categoria.nombre}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )
                    })}
                  </div>
                )}
              </Tabs>
            )}
          </TabsContent>

          <TabsContent value="resultados" className="space-y-4">
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                <CardTitle className="flex items-center gap-2">
                  <MicVocal className="h-5 w-5" />
                  Promedios de los jueces
                </CardTitle>
                <CardDescription>
                  {jueces.length
                    ? `${jueces.length} juez${jueces.length === 1 ? "" : "es"} con permiso: ${jueces.map((juez) => formatNombre(juez.nombres)).join(", ")}`
                    : "Todavía no hay usuarios con permiso de juez."}
                </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTablaAbierta(true)}
                  disabled={loadingResultados || resultados.length === 0}
                >
                  <Table2 className="mr-2 h-4 w-4" />
                  Tabla por juez
                </Button>
              </CardHeader>
              <CardContent>
                {loadingResultados ? (
                  <p className="text-sm text-gray-500">Cargando resultados...</p>
                ) : resultados.length === 0 ? (
                  <p className="text-sm text-gray-500">Aún no hay participantes con categoría o no hay calificaciones.</p>
                ) : (
                  <div className="space-y-6">
                    {FESTIVAL_CATEGORIAS.map((categoria) => {
                      const items = resultados
                        .filter((item) => item.categoria === categoria.id)
                        .sort((a, b) => b.promedioTotal - a.promedioTotal || a.orden - b.orden)
                      return (
                        <section key={categoria.id}>
                          <h3 className="mb-2 font-semibold text-gray-900">{categoria.nombre}</h3>
                          {items.length === 0 ? (
                            <p className="text-sm text-gray-500">Sin participantes en esta categoría.</p>
                          ) : (
                            <div className="space-y-2">
                              {items.map((item, index) => (
                                <div key={item.userId} className="rounded-xl border p-3">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                      <p className="font-medium">
                                        {index + 1}. {formatNombre(item.nombres)}
                                        {item.cancion ? ` / ${item.cancion}` : ""}
                                      </p>
                                      <p className="text-xs text-gray-500">
                                        {item.jueces.length
                                          ? `Calificaron: ${item.jueces.join(", ")}`
                                          : "Sin calificaciones"}
                                      </p>
                                    </div>
                                    <p className="text-lg font-bold text-amber-700">
                                      {item.promedioTotal}
                                      <span className="text-sm font-medium text-gray-500"> / {maximoCategoria(categoria.id)}</span>
                                    </p>
                                  </div>
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    {categoria.criterios.map((criterio) => (
                                      <Badge key={criterio.id} variant="secondary">
                                        {criterio.nombre}: {item.promedios[criterio.id] ?? 0}/{criterio.max}
                                      </Badge>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </section>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Dialog open={tablaAbierta} onOpenChange={setTablaAbierta}>
              <DialogContent className="max-h-[90vh] w-[95vw] max-w-6xl overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Resultados de cada juez</DialogTitle>
                  <DialogDescription>
                    Cada columna es la hoja de un juez. La celda vacía significa que todavía no calificó a esa persona. El promedio usa solo a quienes ya guardaron su puntaje.
                  </DialogDescription>
                </DialogHeader>
                <Tabs defaultValue={FESTIVAL_CATEGORIAS[0].id}>
                  <TabsList className="flex h-auto flex-wrap justify-start">
                    {FESTIVAL_CATEGORIAS.map((categoria) => (
                      <TabsTrigger key={categoria.id} value={categoria.id}>
                        {categoria.nombre}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  {FESTIVAL_CATEGORIAS.map((categoria) => {
                    const items = resultados
                      .filter((item) => item.categoria === categoria.id)
                      .sort((a, b) => b.promedioTotal - a.promedioTotal || a.orden - b.orden)
                    const hojas = new Map(
                      calificaciones
                        .filter((item) => item.categoria === categoria.id)
                        .map((item) => [`${item.participanteId}:${item.juezId}`, item]),
                    )
                    return (
                      <TabsContent key={categoria.id} value={categoria.id}>
                        {items.length === 0 ? (
                          <p className="py-6 text-sm text-gray-500">Sin participantes en esta lista.</p>
                        ) : (
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead className="w-10">#</TableHead>
                                <TableHead>Participante</TableHead>
                                {columnasJuez.map((juez) => (
                                  <TableHead key={juez.id} className="min-w-[140px] text-right">
                                    {formatNombre(juez.nombre)}
                                  </TableHead>
                                ))}
                                <TableHead className="text-right">Promedio</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {items.map((item, index) => (
                                <TableRow key={item.userId}>
                                  <TableCell>{index + 1}</TableCell>
                                  <TableCell>
                                    <p className="font-medium">{formatNombre(item.nombres)}</p>
                                    {item.cancion ? <p className="text-xs text-gray-500">{item.cancion}</p> : null}
                                  </TableCell>
                                  {columnasJuez.map((juez) => {
                                    const hoja = hojas.get(`${item.userId}:${juez.id}`)
                                    return (
                                      <TableCell key={juez.id} className="text-right align-top">
                                        {hoja ? (
                                          <div>
                                            <p className="font-semibold">{hoja.total}</p>
                                            <p className="text-[11px] leading-snug text-gray-500">
                                              {categoria.criterios
                                                .map((criterio) => `${criterio.nombre} ${hoja.puntajes[criterio.id] ?? "—"}`)
                                                .join(" · ")}
                                            </p>
                                          </div>
                                        ) : (
                                          "—"
                                        )}
                                      </TableCell>
                                    )
                                  })}
                                  <TableCell className="text-right font-semibold text-amber-700">
                                    {item.jueces.length ? item.promedioTotal : "—"}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        )}
                      </TabsContent>
                    )
                  })}
                </Tabs>
              </DialogContent>
            </Dialog>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
