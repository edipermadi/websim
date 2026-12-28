import { FUNCTIONS as COMMON } from '../../core/libc/docs'

/** What each function of the C library does, for the help in the editor. The arguments go in a0 to a7. */
export const FUNCTIONS: typeof COMMON = {
  ...COMMON,
  printf: ['int printf(const char *format, ...)', 'Prints text, with a value in place of each `%d`, `%x`, `%s` or similar. A double for `%f` takes two registers: `a2` and `a3`, `a4` and `a5`, or `a6` and `a7`.'],
  fflush: ['int fflush(FILE *stream)', 'Has no effect here, since nothing is held back.'],
  exit: ['void exit(int code)', 'Ends the program.'],
  strtod: ['double strtod(const char *s, char **end)', 'Turns text into a double, in `fa0`. If `end` is not 0, the address after the number goes there.'],
  atof: ['double atof(const char *s)', 'Turns text into a double, in `fa0`.'],
}
