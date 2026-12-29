/** Partes grandes do app (Excel, foto de iPhone) só são baixadas quando alguém usa. */
export class PartLoadError extends Error {
  constructor(cause: unknown) {
    super(
      'Não foi possível baixar uma parte do app. Confira a internet e recarregue a página: pode ser que haja uma versão nova.',
      { cause }
    )
    this.name = 'PartLoadError'
  }
}

/**
 * Sem internet, ou com a aba aberta desde antes de uma publicação, o arquivo não vem e o
 * navegador só diz "Failed to fetch dynamically imported module". Aqui vira um aviso claro.
 */
export async function loadPart<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (e) {
    throw new PartLoadError(e)
  }
}
