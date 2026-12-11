// The shopping list in walking order: groups in the order most Dutch supermarkets lay them out (fresh at the door,
// frozen last so it stays cold). A product's group comes from the AH product the planner picked for it (every
// delivery has an AH basket, whatever the store), else from words in its name. Shops differ a little per branch:
// this is a good route, not a map of one store.
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export const AISLES = ['Groente en fruit', 'Brood', 'Vlees, vis en vega', 'Kant-en-klaar', 'Vleeswaren en kaas',
  'Zuivel en eieren', 'Ontbijt en beleg', 'Pasta, rijst en wereldkeuken', 'Soepen, sauzen en kruiden',
  'Snoep en snacks', 'Drinken', 'Drogisterij en huishouden', 'Diepvries', 'Overig'] as const
export type Aisle = (typeof AISLES)[number]

const BY_CATEGORY: Record<string, Aisle> = {
  'Groente, aardappelen': 'Groente en fruit', 'Fruit, verse sappen': 'Groente en fruit',
  'Bakkerij': 'Brood',
  'Vlees': 'Vlees, vis en vega', 'Vis': 'Vlees, vis en vega', 'Vegetarisch, vegan en plantaardig': 'Vlees, vis en vega',
  'Maaltijden, salades': 'Kant-en-klaar',
  'Vleeswaren': 'Vleeswaren en kaas', 'Kaas': 'Vleeswaren en kaas',
  'Zuivel, eieren': 'Zuivel en eieren',
  'Ontbijtgranen, beleg': 'Ontbijt en beleg',
  'Pasta, rijst, wereldkeuken': 'Pasta, rijst en wereldkeuken',
  'Soepen, sauzen, kruiden, olie': 'Soepen, sauzen en kruiden',
  'Koek, snoep, chocolade': 'Snoep en snacks', 'Borrel, chips, snacks': 'Snoep en snacks', 'Tussendoortjes': 'Snoep en snacks',
  'Frisdrank, sappen, water': 'Drinken', 'Koffie, thee': 'Drinken', 'Bier, wijn, aperitieven': 'Drinken',
  'Drogisterij': 'Drogisterij en huishouden', 'Huishouden': 'Drogisterij en huishouden', 'Huisdier': 'Drogisterij en huishouden',
  'Baby en kind': 'Drogisterij en huishouden', 'Gezondheid en sport': 'Drogisterij en huishouden',
  'Koken, tafelen, vrije tijd': 'Drogisterij en huishouden',
  'Diepvries': 'Diepvries',
}

// For products without an AH match. First match wins, so the more specific words come first.
const BY_WORD: [RegExp, Aisle][] = [
  [/diepvries|bevroren|ijsjes?\b/, 'Diepvries'],
  [/maaltijdsalade|kant[- ]?en[- ]?klaar|maaltijd\b|wrap.*kip|pizza/, 'Kant-en-klaar'],
  [/soep|saus|bouillon|kruid|peper|zout|olie|azijn|ketjap|sojasaus|pasta?\b.*tomaat|tomatenpuree|passata|gezeefd|tomatenblokjes|currypasta|kerrie|paprikapoeder|gember|knoflook|mosterd|mayonaise/, 'Soepen, sauzen en kruiden'],
  [/rijst|pasta|spaghetti|penne|macaroni|noedel|mie\b|couscous|wraps?|tortilla|linzen|bonen|kikkererwten|kokosmelk|tacoschelp/, 'Pasta, rijst en wereldkeuken'],
  [/kwark|yoghurt|melk|vla|eieren|\bei\b|room|boter|skyr/, 'Zuivel en eieren'],
  [/kaas|ham|salami|kipfilet beleg|rookvlees|vleeswaren/, 'Vleeswaren en kaas'],
  [/gehakt|kip|kalkoen|rund|varken|biefstuk|worst|spek|zalm|kabeljauw|vis|garnalen|tofu|tempeh|vega/, 'Vlees, vis en vega'],
  [/brood|bollen|broodjes|stokbrood|croissant|beschuit|crackers?/, 'Brood'],
  [/havermout|muesli|granola|cruesli|cornflakes|pindakaas|jam|hagelslag|honing/, 'Ontbijt en beleg'],
  [/appel|peer|banaan|bananen|sinaasappel|mandarijn|bessen|druiven|kiwi|aardbei|citroen|limoen|mango|ananas|fruit/, 'Groente en fruit'],
  [/ui|uien|tomaat|tomaten|komkommer|paprika|wortel|sla\b|spinazie|broccoli|bloemkool|courgette|aubergine|prei|champignon|aardappel|krieltjes|sperzieb|avocado|groente|kool|bosui|rucola|andijvie/, 'Groente en fruit'],
  [/koek|chocola|snoep|chips|nootjes|noten|repen/, 'Snoep en snacks'],
  [/koffie|thee|sap\b|frisdrank|water|bier|wijn|cola/, 'Drinken'],
  [/wc-papier|toiletpapier|afwas|wasmiddel|tandpasta|shampoo|zeep|kattenvoer|kattenbak|vuilniszak/, 'Drogisterij en huishouden'],
]

/** The group a shopping item goes in: what its name says first when it clearly says so (frozen, a soup, ...),
 *  else its AH product's category, else the first word match, else Overig. */
export function aisleOf(item: string, category?: string): Aisle {
  const name = item.toLowerCase()
  if (/diepvries|bevroren/.test(name)) return 'Diepvries'   // the AH match may be a fresh look-alike
  if (/kokosmelk/.test(name)) return 'Pasta, rijst en wereldkeuken'   // AH files it under dairy; shops keep it with the curries
  if (category && BY_CATEGORY[category]) return BY_CATEGORY[category]
  return BY_WORD.find(([re]) => re.test(name))?.[1] ?? 'Overig'
}

/** Shopping item (lower case) -> AH category, from the delivery's AH basket. */
export function useCategories(deliveryId: string) {
  const [cats, setCats] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    let live = true
    ;(async () => {
      const { data: lines } = await supabase.from('delivery_items').select('product_id, for_item').eq('delivery_id', deliveryId).eq('store', 'ah')
      if (!lines?.length) return
      const { data: prods } = await supabase.from('products').select('id, category').eq('store', 'ah').in('id', [...new Set(lines.map((l) => l.product_id))])
      const byId = new Map((prods ?? []).map((p) => [p.id as string, p.category as string]))
      const out = new Map<string, string>()
      for (const l of lines) {
        const c = byId.get(l.product_id)
        if (c) for (const f of (l.for_item ?? '').split(' | ')) if (f.trim()) out.set(f.trim().toLowerCase(), c)
      }
      if (live) setCats(out)
    })()
    return () => { live = false }
  }, [deliveryId])
  return cats
}

/** The route to walk: the household's own order (sections it knows), then any section it hasn't placed yet. */
export function routeOrder(saved: string[] | null | undefined): Aisle[] {
  const own = (saved ?? []).filter((a): a is Aisle => (AISLES as readonly string[]).includes(a))
  return [...new Set([...own, ...AISLES])]
}

/** Items grouped in walking order; within a group alphabetical. */
export function byAisle<T extends { item: string }>(items: T[], cats: Map<string, string>, order: Aisle[] = [...AISLES]) {
  const groups = new Map<Aisle, T[]>()
  for (const it of items) {
    const a = aisleOf(it.item, cats.get(it.item.toLowerCase()))
    groups.set(a, [...(groups.get(a) ?? []), it])
  }
  return order.filter((a) => groups.has(a)).map((a) => ({ aisle: a, items: groups.get(a)!.sort((x, y) => x.item.localeCompare(y.item, 'nl')) }))
}
