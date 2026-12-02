/** `{ [key]: value }`, or nothing when the value is undefined, to spread into optional fields. */
export const definedProp = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  value === undefined ? {} : ({ [key]: value } as { [P in K]?: V });
