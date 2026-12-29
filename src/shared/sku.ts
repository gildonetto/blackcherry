/**
 * SKU do modelo: "BC" + número sequencial de 4 dígitos (BC0001…), editável.
 * SKU da variação: modelo + cor por extenso + tamanho (BC0001-AZULMARINHO-GG).
 * A cor por extenso é sempre legível e nunca colide (Verde ≠ Vermelho).
 */

/** Remove acentos e tudo que não for letra/número: "Azul Marinho" -> "AZULMARINHO". */
export function skuPart(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

export function variantSku(baseSku: string, color: string, size: string): string {
  return [skuPart(baseSku), skuPart(color), skuPart(size)].join('-')
}

/** Próximo SKU de modelo a partir dos existentes: ["BC0001","BC0007","X1"] -> "BC0008". */
export function nextProductSku(existing: string[]): string {
  const max = existing.reduce((m, sku) => {
    const match = /^BC(\d+)$/i.exec(sku.trim())
    return match ? Math.max(m, Number(match[1])) : m
  }, 0)
  return `BC${String(max + 1).padStart(4, '0')}`
}
