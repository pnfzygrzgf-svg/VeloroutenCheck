// ── Ebenen, die der VeloroutenCheck auch ohne Segmente für den Kartenausschnitt lädt ──
// Nur Anzeige: Sie fliessen nicht in die Bewertung. Laden und Stand kommen aus dem Baustein, hier stehen nur die Quellen und ihre Meldung für den Bericht.

import { ladeBundAusschnitt, bundAbfrage } from './kartenbaustein/bund'
import { ausschnittKreis, BAUZONEN, STRASSENKLASSEN_TLM, type BundEbene, type EigeneEbene } from './kartenbaustein/ebenenAusschnitt'
import type { KartenObjekt } from './kartenbaustein/modell'
import { ladeAstraStand } from './kartenbaustein/unfaelle'
import { datenGeneration, meldeQuelleStand, meldeQuellenFehler } from './datenstand'
import { ladeGebiet } from './e5/daten/anbieter/gemeinsam/gebiet'
import { ladeRegional, type RegionalObjekt } from './e5/daten/anbieter/gemeinsam/regional'
import { regionalFuer, type RegionalDienst } from './e5/daten/anbieter/gemeinsam/regionalDienste'
import type { Gemeinde } from './e5/daten/anbieter/gemeinsam/typen'
import { wgs } from './e5/geo'

export const TEXT_ANZEIGE = 'nur Kartenkontext, keine Wirkung auf die Bewertung'

const staende = new Map<string, Promise<string>>()
const standVon = (layer: string): Promise<string> => {
  const s = staende.get(layer) ?? ladeAstraStand(layer).catch(() => { staende.delete(layer); return 'unbekannt' })
  staende.set(layer, s)
  return s
}

/** Ebene des Bundes mit Meldung an «Datenquellen und Ladezustand» */
function mitMeldung(e: BundEbene, name: string): EigeneEbene {
  return { ...e, async laden(box, signal) {
    const generation = datenGeneration(), url = bundAbfrage(e.layer, box), id = `ausschnitt.${e.id}`
    try {
      const liste = (await ladeBundAusschnitt(e.layer, box, signal)).flatMap(e.lesen)
      meldeQuelleStand(id, name, url, e.id, await standVon(e.layer), new Date().toISOString(), generation)
      return liste
    } catch (x) {
      if (!signal.aborted) meldeQuellenFehler(id, name, url, e.id, x, generation)
      throw x
    }
  } }
}

export const lsaDienste = (orte: readonly Gemeinde[]): RegionalDienst[] => regionalFuer(orte).filter(d => d.art === 'lsa')

export function lsaObjekte(d: Pick<RegionalDienst, 'name' | 'anbieter'>, objekte: readonly RegionalObjekt[]): KartenObjekt[] {
  return objekte.flatMap(o => (o.verkehr === 'lsa' ? (o.punkte ?? []).map((punkt, i) => ({ id: `${o.id}:${i}`, punkt, klasse: 'lsa', quelle: `${d.anbieter}, ${d.name}`,
    text: `${o.name || 'Lichtsignalanlage'}; Anlagenpunkt, keine Signalgruppe; ${d.anbieter}` })) : []))
}

/** Alle Inventare der Gemeinden im Ausschnitt, die fünf der gemeinsamen Liste */
export const LICHTSIGNALE: EigeneEbene = {
  id: 'lsa', titel: 'Lichtsignale', quelle: `Amtliche Inventare; Anlagenpunkte, keine Signalgruppen; ${TEXT_ANZEIGE}`, legende: [['lsa', '#b91c1c', 'Anlagenstandort', 'L']],
  async laden(box, signal) {
    const generation = datenGeneration(), { mitte, r } = ausschnittKreis(box), [lat, lon] = wgs(mitte[0], mitte[1])
    const orte = (await ladeGebiet(lat, lon, r, signal)).daten.imAusschnitt
    const teile = await Promise.all(lsaDienste(orte).map(async d => {
      const name = `${d.anbieter}: ${d.name}`
      try {
        const a = await ladeRegional(d, mitte, r, signal)
        meldeQuelleStand(`ausschnitt.${d.id}`, name, a.daten.url, 'lsa', a.daten.datenstand, a.daten.abgerufen, generation)
        return lsaObjekte(d, a.daten.objekte)
      } catch (x) {
        if (!signal.aborted) meldeQuellenFehler(`ausschnitt.${d.id}`, name, d.url, 'lsa', x, generation)
        throw x
      }
    }))
    return teile.flat()
  },
}

// ── Markierungen Genf (SITG, OTC_MARQUAGE_LIGNE): jede gemalte Linie nach Funktion, nur im Kanton Genf ──
const GE_MARKIERUNG_URL = 'https://vector.sitg.ge.ch/arcgis/rest/services/OTC_MARQUAGE_LIGNE/FeatureServer/0'
const GE_KASTEN = [2484000, 1108000, 2514000, 1136000] as const   // Kanton Genf in LV95, grob
const GE_SEITE = 4000, GE_SEITEN_MAX = 5
type GeFeature = { properties?: { TYPE?: unknown } | null; geometry?: { type?: string; coordinates?: unknown } | null }
export type GeKlasse = 'geVelo' | 'geGelb' | 'geWeiss' | 'geBlau'
/** Farbe und Funktion aus dem Typ: Velo und Fussgänger, ÖV und gelbe Parkfelder sind gelb, Fahrverkehr und weisse Parkfelder weiss */
export function geKlasse(typ: string): GeKlasse {
  if (typ.startsWith('Cyclable')) return 'geVelo'
  if (typ === 'Stationnement bleu') return 'geBlau'
  if (typ.startsWith('Piéton') || typ.startsWith('Transport commun') || typ === 'Stationnement jaune') return 'geGelb'
  return 'geWeiss'
}
const istP = (c: unknown): c is [number, number] => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number'
function geLinien(g: GeFeature['geometry']): [number, number][][] {
  const roh: unknown[] = g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' && Array.isArray(g.coordinates) ? g.coordinates : []
  return roh.map(l => (Array.isArray(l) ? l.filter(istP).map(p => [p[0], p[1]] as [number, number]) : [])).filter(l => l.length >= 2)
}
export function geMarkierungObjekte(features: readonly GeFeature[], start = 0): KartenObjekt[] {
  return features.flatMap((f, i) => {
    const typ = typeof f.properties?.TYPE === 'string' ? f.properties.TYPE.trim() : '', linien = geLinien(f.geometry)
    if (!typ || !linien.length) return []
    return [{ id: `ge.markierungLinie:${start + i}`, linien, klasse: geKlasse(typ), text: `${typ}; SITG, Markierungslinie (Canton de Genève)` }]
  })
}
export const geImKasten = (box: string): boolean => {
  const [w, s, o, n] = box.split(',').map(Number)
  return o >= GE_KASTEN[0] && w <= GE_KASTEN[2] && n >= GE_KASTEN[1] && s <= GE_KASTEN[3]
}
/** Menütext der Genfer Ebene: ausserhalb des Kantons statt «0 im Ausschnitt» ein klarer Hinweis */
export function geZahlText(stand: string, mitte: { e: number; n: number } | null): string {
  if (!mitte || !/^0 im Ausschnitt/.test(stand)) return stand
  return geImKasten(`${mitte.e},${mitte.n},${mitte.e},${mitte.n}`) ? stand : 'hier keine Daten (nur Kanton Genf)'
}
export const MARKIERUNGEN_GE: EigeneEbene = {
  id: 'markierungGe', titel: 'Markierungen Genf (SITG)', quelle: `SITG, Canton de Genève: Marquage routier, Linien nach Funktion (OTC_MARQUAGE_LIGNE); Données SITG; ${TEXT_ANZEIGE}`,
  legende: [['geVelo', '#d97706', 'Velo (Cyclable)'], ['geGelb', '#facc15', 'übrige gelbe: Fussgänger, ÖV, Parkfeld gelb'], ['geWeiss', '#475569', 'weisse: Fahrverkehr, Parkfeld weiss'], ['geBlau', '#2563eb', 'Parkfeld blau']],
  async laden(box, signal) {
    if (!geImKasten(box)) return []
    const generation = datenGeneration(), name = 'SITG, Canton de Genève: Marquage routier (Linien)'
    const url = (seite: number) => `${GE_MARKIERUNG_URL}/query?where=1%3D1&geometry=${box}&geometryType=esriGeometryEnvelope&inSR=2056&outSR=2056&spatialRel=esriSpatialRelIntersects&outFields=TYPE&f=geojson&resultOffset=${seite * GE_SEITE}&resultRecordCount=${GE_SEITE}`
    try {
      const aus: KartenObjekt[] = []
      for (let seite = 0; seite < GE_SEITEN_MAX; seite++) {
        const r = await fetch(url(seite), { signal })
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const j = await r.json() as { features?: GeFeature[]; error?: { message?: string } }
        if (j.error) throw new Error(j.error.message ?? 'Fehler des Dienstes')
        const f = j.features ?? []
        aus.push(...geMarkierungObjekte(f, aus.length))
        if (f.length < GE_SEITE) break
      }
      meldeQuelleStand('ausschnitt.markierungGe', name, url(0), 'markierungGe', 'laufend nachgeführt, ohne Datum im Dienst', new Date().toISOString(), generation)
      return aus
    } catch (x) {
      if (!signal.aborted) meldeQuellenFehler('ausschnitt.markierungGe', name, url(0), 'markierungGe', x, generation)
      throw x
    }
  },
}

/** Flächen zuerst, damit sie nicht über den Linien liegen */
export const AUSSCHNITT_EBENEN: readonly EigeneEbene[] = [mitMeldung(BAUZONEN, 'Bauzonen Schweiz (ARE)'), mitMeldung(STRASSENKLASSEN_TLM, 'Strassen swissTLM3D (swisstopo)'), MARKIERUNGEN_GE, LICHTSIGNALE]
