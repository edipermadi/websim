import { FUNCTIONS as COMMON } from '../../core/libc/docs'

/** What each function of the C library does, for the help in the editor. The arguments go in x0 to x7, and floating-point ones in d0 to d7. */
export const FUNCTIONS: typeof COMMON = {
  ...COMMON,
  strtod: ['double strtod(const char *s, char **end)', 'Turns text into a double, in `d0`. If `end` is not 0, the address after the number goes there.'],
  atof: ['double atof(const char *s)', 'Turns text into a double, in `d0`.'],
  labs: ['long labs(long n)', 'Returns the 64-bit number without its sign.'],
}
