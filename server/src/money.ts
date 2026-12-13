// CKB amounts move between the API's decimal strings and the database's whole shannons
// without floating point: "0.1" + "0.2" must be exactly "0.3".
export const SHANNONS_PER_CKB = 100_000_000

// A plain decimal with at most 8 places (1 shannon): no exponents, hex, signs or spaces.
export const AMOUNT = /^\d{1,4}(\.\d{1,8})?$/

export function toShannons(amount: string) {
  if (!AMOUNT.test(amount)) throw new Error(`Not a CKB amount: ${amount}`)
  const [whole, frac = ''] = amount.split('.')
  return Number(whole) * SHANNONS_PER_CKB + Number(frac.padEnd(8, '0'))
}

export function fromShannons(shannons: number) {
  const whole = Math.floor(shannons / SHANNONS_PER_CKB)
  const frac = String(shannons % SHANNONS_PER_CKB).padStart(8, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : String(whole)
}
