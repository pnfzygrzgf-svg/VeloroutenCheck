import { describe, expect, it } from 'vitest'
import { AUSSCHNITT_EBENEN, geImKasten, geZahlText, geKlasse, geMarkierungObjekte, lsaDienste, lsaObjekte, MARKIERUNGEN_GE } from './ausschnittEbenen'
import { EBENEN } from './ebenen'
import type { RegionalObjekt } from './e5/daten/anbieter/gemeinsam/regional'

const ort = (kanton: string, bfs: number) => ({ kanton, bfs, name: 'x' })
const objekt = (x: Partial<RegionalObjekt>): RegionalObjekt => ({ id: 'ge.lsa:1:a', name: '123', tempo: null, zone: null, bestaetigen: false, hinweis: '', stand: null, ...x })

describe('Lichtsignale im Ausschnitt', () => {
  it('fragt alle fünf Inventare je nach Ort', () => {
    const ids = (kanton: string, bfs: number) => lsaDienste([ort(kanton, bfs)]).map(d => d.id)
    expect(ids('ZH', 261)).toEqual(['stadtzh.lsa'])
    expect(ids('ZH', 191)).toEqual(['ktzh.lsa'])
    expect(ids('GE', 6621)).toEqual(['ge.lsa'])
    expect(ids('BS', 2701)).toEqual(['bs.lsa'])
    expect(ids('LU', 1061)).toEqual(['lu.lsa'])
    expect(ids('BE', 351)).toEqual([])
  })
  it('liest nur Anlagen und nennt die Quelle', () => {
    const d = { name: 'Lichtsignalanlagen (Genève)', anbieter: 'SITG, Canton de Genève' }
    expect(lsaObjekte(d, [objekt({ verkehr: 'lsa', punkte: [[2500000, 1118000]] }), objekt({ punkte: [[2500000, 1118000]] })])).toEqual([{ id: 'ge.lsa:1:a:0', punkt: [2500000, 1118000], klasse: 'lsa',
      quelle: 'SITG, Canton de Genève, Lichtsignalanlagen (Genève)', text: '123; Anlagenpunkt, keine Signalgruppe; SITG, Canton de Genève' }])
  })
  it('jede Ebene der Karte steht im Menü', () => {
    for (const e of AUSSCHNITT_EBENEN) expect(EBENEN.map(x => x.id)).toContain(e.id)
  })
})

describe('Markierungen Genf im Ausschnitt', () => {
  it('ordnet die Typen des SITG der Farbe und Funktion zu', () => {
    expect(geKlasse('Cyclable - Ligne continue')).toBe('geVelo')
    expect(geKlasse('Cyclable - Ligne 1 - 1')).toBe('geVelo')
    expect(geKlasse('Piéton')).toBe('geGelb')
    expect(geKlasse('Transport commun - Autre')).toBe('geGelb')
    expect(geKlasse('Stationnement jaune')).toBe('geGelb')
    expect(geKlasse('Stationnement bleu')).toBe('geBlau')
    expect(geKlasse('Transport individuel - Ligne continue')).toBe('geWeiss')
    expect(geKlasse('Stationnement blanc')).toBe('geWeiss')
  })
  it('liest Linien und Mehrfachlinien in LV95, ohne Typ oder Geometrie nichts', () => {
    const o = geMarkierungObjekte([
      { properties: { TYPE: 'Cyclable - Ligne continue' }, geometry: { type: 'LineString', coordinates: [[2499905.5, 1117449.4], [2499901.1, 1117458.5]] } },
      { properties: { TYPE: 'Piéton' }, geometry: { type: 'MultiLineString', coordinates: [[[1, 2], [3, 4]], [[5, 6]]] } },
      { properties: {}, geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] } },
      { properties: { TYPE: 'Piéton' }, geometry: null },
    ])
    expect(o.map(x => [x.klasse, x.linien?.length])).toEqual([['geVelo', 1], ['geGelb', 1]])
    expect(o[0].text).toBe('Cyclable - Ligne continue; SITG, Markierungslinie (Canton de Genève)')
  })
  it('fragt nur im Kanton Genf', () => {
    expect(geImKasten('2499300,1116900,2500400,1117700')).toBe(true)
    expect(geImKasten('2600000,1199000,2601000,1200000')).toBe(false)
  })
  it('nennt ausserhalb Genf «hier keine Daten» statt «0 im Ausschnitt»', () => {
    expect(geZahlText('0 im Ausschnitt', { e: 2539294, n: 1181726 })).toBe('hier keine Daten (nur Kanton Genf)')
    expect(geZahlText('0 im Ausschnitt', { e: 2499800, n: 1117300 })).toBe('0 im Ausschnitt')
    expect(geZahlText('1’508 im Ausschnitt', { e: 2539294, n: 1181726 })).toBe('1’508 im Ausschnitt')
    expect(geZahlText('wird geladen …', null)).toBe('wird geladen …')
  })
  it('Legende und Quelle wie im Menü', () => {
    const def = EBENEN.find(e => e.id === 'markierungGe')
    expect(def?.legende).toEqual(MARKIERUNGEN_GE.legende.map(l => [...l]))
    expect(def?.titel).toBe(MARKIERUNGEN_GE.titel)
  })
})
