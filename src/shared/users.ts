/** Mesma regra da função criar-usuaria: 8+ caracteres, com letras e números. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.'
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password))
    return 'A senha precisa ter letras e números.'
  return null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function newUserProblem(input: {
  name: string
  email: string
  password: string
}): string | null {
  if (!input.name.trim()) return 'Escreva o nome.'
  if (!EMAIL.test(input.email.trim())) return 'Confira o e-mail.'
  return passwordProblem(input.password)
}
