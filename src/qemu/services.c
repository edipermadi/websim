/* The services svc #0 to svc #6 of the simulator, so that programs that use them also run here. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int _write(int file, const char *text, int length);

/* Prints as few digits as identify the number. */
static void print(char *text, double v, int single) {
    for (int digits = 1; digits <= 17; digits++) {
        sprintf(text, "%.*g", digits, v);
        double back = strtod(text, 0);
        if (single ? (float)back == (float)v : back == v) return;
    }
}

/* registers: r0 to r3 of the caller. d0: the bits of d0, with s0 in the low half. */
void __service(int number, uint32_t *registers, uint64_t d0) {
    union { uint64_t bits; float s0; double d0; } fp = { d0 };
    uint32_t r0 = registers[0];
    char text[32];
    switch (number) {
    case 0: exit((int)r0);
    case 1: text[0] = (char)r0; _write(1, text, 1); return;
    case 2: sprintf(text, "%ld", (long)r0); break;
    case 3: _write(1, (char *)r0, (int)strlen((char *)r0)); return;
    case 4: sprintf(text, "0x%08lx", (unsigned long)r0); break;
    case 5: print(text, (double)fp.s0, 1); break;
    case 6: print(text, fp.d0, 0); break;
    default: printf("svc #%d is not a service\n", number); exit(1);
    }
    _write(1, text, (int)strlen(text));
}
