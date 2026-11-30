// Mock payment: any well-formed card passes, there is no Luhn check and nothing is charged.
export function checkCard(number: string, expiry: string, cvc: string, now = new Date()) {
  const errors: string[] = []
  if (!/^\d{12,19}$/.test(number)) errors.push('Card number must be 12 to 19 digits.')
  const [, mm, yy] = expiry.match(/^(0[1-9]|1[0-2])\s*\/\s*(\d{2})$/) ?? []
  if (!mm) errors.push('Expiry must look like MM/YY.')
  else if (new Date(2000 + Number(yy), Number(mm), 1) <= now) errors.push('Card has expired.')
  if (!/^\d{3,4}$/.test(cvc)) errors.push('Security code must be 3 or 4 digits.')
  return errors
}

export const cardBrand = (n: string) => (n.startsWith('4') ? 'Visa' : /^(5[1-5]|2[2-7])/.test(n) ? 'Mastercard' : /^3[47]/.test(n) ? 'Amex' : 'Card')

export const isEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 120
