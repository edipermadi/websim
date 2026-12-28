/* What picolibc needs from the system, and the services of the simulator, for QEMU's "virt" board with a RISC-V CPU.
   tests/generate-libc-rv32.mjs compiles this into the library, so the simulator and QEMU run the same code. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* The serial port of the board: a 16550, whose registers are bytes. */
#define UART(offset) (*(volatile uint8_t *)(0x10000000UL + (offset)))
/* A word that ends the emulation. */
#define FINISHER (*(volatile uint32_t *)0x00100000UL)

static int put(char c, FILE *file) {
    (void)file;
    while (!(UART(5) & 0x20)) {} /* state: wait until it can send */
    UART(0) = (uint8_t)c;
    return (uint8_t)c;
}

/* Waits for a byte. The simulator stops at this fence, which is the hint "pause", until there is input. */
static int get(void) {
    while (!(UART(5) & 1)) __asm__(".word 0x0100000f"); /* state: nothing has arrived */
    return UART(0);
}

/* Reads up to the end of a line and shows what is typed, since QEMU's terminal does not. */
static int read(char *to, int length) {
    int n = 0;
    while (n < length) {
        int c = get();
        if (c == '\r') c = '\n';
        if (c == 4 && n == 0) return 0; /* Ctrl-D: the end of the input */
        if (c == 8 || c == 127) {       /* backspace */
            if (n) { n--; put(8, 0); put(' ', 0); put(8, 0); }
            continue;
        }
        put((char)c, 0);
        to[n++] = (char)c;
        if (c == '\n') break;
    }
    return n;
}

/* The library takes its input from here, a line at a time. */
static int next(FILE *file) {
    static char line[128];
    static int at, end;
    (void)file;
    if (at == end) { at = 0; end = read(line, sizeof line); }
    return end ? (uint8_t)line[at++] : EOF;
}

static FILE serial = FDEV_SETUP_STREAM(put, next, NULL, _FDEV_SETUP_RW);
FILE *const stdin = &serial;
FILE *const stdout = &serial;
FILE *const stderr = &serial;

void _exit(int code) {
    FINISHER = code ? ((uint32_t)code << 16) | 0x3333 : 0x5555;
    for (;;) {}
}

/* ---- the services of ecall, for start.s; the simulator has its own ---- */

static void print(const char *text) { while (*text) put(*text++, 0); }

/* Prints as few digits as identify the number, and an exponent only below 1e-6 and from 1e21 on. */
static void print_number(double v, int single) {
    char text[32];
    if (v != v) { print("nan"); return; }
    if (v - v != 0) { print(v < 0 ? "-inf" : "inf"); return; }
    for (int digits = 0; digits < 17; digits++) {
        sprintf(text, "%.*e", digits, v); /* such as -1.25e+01 */
        double back = strtod(text, 0);
        if (single ? (float)back == (float)v : back == v) break;
    }
    char *c = text, digits[20];
    int n = 0;
    if (*c == '-') put(*c++, 0);
    for (; *c != 'e'; c++) if (*c != '.') digits[n++] = *c;
    int exponent = (int)strtol(c + 1, 0, 10);
    int fixed = exponent >= -6 && exponent < 21;
    int point = fixed ? exponent + 1 : 1; /* so many digits are before the point */
    for (int k = point < 1 ? point - 1 : 0; k < n || k < point; k++) {
        if (k == point && k > 0) put('.', 0);
        put(k >= 0 && k < n ? digits[k] : '0', 0);
        if (k == point - 1 && k < 0) put('.', 0);
    }
    if (!fixed) { sprintf(text, "e%+d", exponent); print(text); }
}

/* x: x0 to x31 of the caller. fa0: the bits of fa0, with a single in the low half. */
void __service(uint32_t *x, uint64_t *fa0) {
    uint32_t *a = x + 10;
    union { uint32_t bits; float value; } single;
    union { uint64_t bits; double value; } wide;
    char text[80];
    switch (a[7]) {
    case 1: sprintf(text, "%ld", (long)a[0]); break;
    case 2: single.bits = (uint32_t)*fa0; print_number((double)single.value, 1); return;
    case 3: wide.bits = *fa0; print_number(wide.value, 0); return;
    case 4: print((char *)a[0]); return;
    case 5: case 6: case 7: { /* a line; what does not fit is lost */
        int n = 0;
        char c;
        while (read(&c, 1) == 1 && c != '\n') if (n < (int)sizeof text - 1) text[n++] = c;
        text[n] = 0;
        if (a[7] == 5) { a[0] = (uint32_t)strtol(text, 0, 10); return; }
        wide.value = strtod(text, 0);
        if (a[7] == 6) { single.value = (float)wide.value; wide.bits = 0xffffffff00000000u | single.bits; }
        *fa0 = wide.bits;
        return;
    }
    case 8: if ((int)a[1] > 0) ((char *)a[0])[read((char *)a[0], (int)a[1] - 1)] = 0; return;
    case 10: exit(0);
    case 11: put((char)a[0], 0); return;
    case 12: read(text, 1); a[0] = (uint8_t)text[0]; return;
    case 34: sprintf(text, "0x%08lx", (unsigned long)a[0]); break;
    case 35: print("0b"); for (int k = 31; k >= 0; k--) put('0' + (a[0] >> k & 1), 0); return;
    case 36: sprintf(text, "%lu", (unsigned long)a[0]); break;
    case 64: for (uint32_t k = 0; k < a[2]; k++) put(((char *)a[1])[k], 0); return;
    case 93: exit((int)a[0]);
    default: printf("\na7 = %ld is not a service\n", (long)a[7]); exit(1);
    }
    print(text);
}

/* What start.s calls for all other traps. */
void __fault(uint32_t cause, uint32_t pc, uint32_t value) {
    printf("\nTrap at 0x%lx: ", (unsigned long)pc);
    switch (cause) {
    case 0: printf("jump to 0x%lx, which is not aligned\n", (unsigned long)value); break;
    case 1: printf("no code can be fetched there\n"); break;
    case 2: printf("illegal instruction 0x%lx\n", (unsigned long)value); break;
    case 4: case 6: printf("0x%lx is not aligned\n", (unsigned long)value); break;
    case 5: case 7: printf("cannot access memory at 0x%lx\n", (unsigned long)value); break;
    default: printf("cause 0x%lx\n", (unsigned long)cause);
    }
    exit(1);
}
