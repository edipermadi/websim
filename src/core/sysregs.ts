export const SYSREGS: Record<string, number> = {
  apsr: 0, iapsr: 1, eapsr: 2, xpsr: 3, ipsr: 5, epsr: 6, iepsr: 7,
  msp: 8, psp: 9, primask: 16, basepri: 17, basepri_max: 18, faultmask: 19, control: 20,
}
export const SYSREG_NAMES: Record<number, string> = Object.fromEntries(Object.entries(SYSREGS).map(([k, v]) => [v, k]))
