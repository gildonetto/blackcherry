/**
 * Lembra a última busca/filtro do inventário enquanto o app está aberto, para
 * que "← Peças" (na ficha) volte exatamente para a lista que ela estava vendo.
 */
const KEY = 'bc:inventario-busca'

export function rememberInventorySearch(search: string): void {
  sessionStorage.setItem(KEY, search)
}

export function inventoryPath(): string {
  const search = sessionStorage.getItem(KEY)
  return search ? `/pecas?${search}` : '/pecas'
}
