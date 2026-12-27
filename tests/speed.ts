/** Runs a loaded program to its end. Returns the speed in million instructions per second of processor time, which leaves out waiting on a busy machine. */
export function speedOf(m: { step(): boolean; executed: number }): number {
  const start = process.cpuUsage()
  while (m.step());
  const { user, system } = process.cpuUsage(start)
  return m.executed / (user + system)
}
