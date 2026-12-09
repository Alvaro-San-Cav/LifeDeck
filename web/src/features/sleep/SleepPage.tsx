import { Page } from '../../components/ui'
import { SleepAirCard } from '../air/SleepAirCard'
import { GarminSleepSync } from './GarminSleepSync'
import { SleepCard } from './SleepCard'
import { SleepFactors } from './SleepFactors'
import { SleepHistory } from './SleepDetail'
import { SleepSettings } from './SleepSettings'

/** Sección Sueño: registro rápido, historial de 30 noches, factores, objetivos y estado de Garmin. */
export function SleepPage() {
  return (
    <Page title="Sueño" subtitle="DESCANSO · 30 NOCHES">
      {/*
        Escritorio: rejilla de 2 columnas con sitio fijo por bloque (el historial coloca los suyos con `page`).
        Izquierda: anoche, cronograma de 30 noches y, fijos al hacer scroll, aire y factores. Derecha: cifras,
        regularidad y la lista de noches. Ajustes y Garmin, al final a lo ancho. La fila 2 es 1fr: la columna
        derecha ocupa las filas 1-2 y lo que sobre cae ahí, sin abrir hueco bajo la tarjeta de anoche.
        En móvil los envoltorios son `contents`/bloques normales: la misma columna de siempre.
      */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)] lg:grid-rows-[auto_1fr_auto_auto] lg:items-start lg:gap-x-8">
        <SleepCard
          heading="Anoche"
          className="lg:col-start-1 lg:row-start-1"
          onOpenHistory={() => document.getElementById('sleep-history')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        />
        <section id="sleep-history" className="scroll-mt-4 lg:contents">
          <SleepHistory page />
        </section>
        <div className="contents lg:sticky lg:top-6 lg:col-start-1 lg:row-start-3 lg:flex lg:flex-col lg:gap-6">
          {/* empty:hidden: sin monitor de aire la ficha no pinta nada y no debe dejar hueco. */}
          <div className="empty:hidden">
            <SleepAirCard />
          </div>
          <SleepFactors />
        </div>
        <div className="contents lg:col-span-2 lg:row-start-4 lg:mt-2 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
          <SleepSettings />
          {/* Conexión del reloj al final de la página (regla de la app). */}
          <GarminSleepSync />
        </div>
      </div>
    </Page>
  )
}
