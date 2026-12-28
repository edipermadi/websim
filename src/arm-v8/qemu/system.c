/* What newlib needs from the system, and the services of the simulator, for QEMU's "virt" board with a 64-bit ARM CPU.
   tests/generate-libc-a64.mjs compiles this into the library, so the simulator and QEMU run the same code. */
#include <errno.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

/* The serial port of the board: a PL011. */
#define UART(offset) (*(volatile uint32_t *)(0x09000000UL + (offset)))

/* Switches the serial port on, if it is not. */
static void start(void) {
    if (!(UART(0x30) & 1)) UART(0x30) = 0x301; /* control: UART, sender and receiver on */
}

static void put(char c) {
    start();
    while (UART(0x18) & 0x20) {} /* flags: wait while the sender is full */
    UART(0) = (uint8_t)c;
}

int _write(int file, const void *from, size_t length) {
    const char *text = from;
    (void)file;
    for (size_t k = 0; k < length; k++) put(text[k]);
    return (int)length;
}

/* Waits for a byte. The simulator stops at yield until there is input. */
static int get(void) {
    start();
    while (UART(0x18) & 0x10) __asm__("yield"); /* flags: the receiver is empty */
    return UART(0) & 0xff;
}

/* Reads up to the end of a line and shows what is typed, since QEMU's terminal does not. */
int _read(int file, void *buffer, size_t length) {
    char *to = buffer;
    size_t n = 0;
    (void)file;
    while (n < length) {
        int c = get();
        if (c == '\r') c = '\n';
        if (c == 4 && n == 0) return 0; /* Ctrl-D: the end of the input */
        if (c == 8 || c == 127) {       /* backspace */
            if (n) { n--; put(8); put(' '); put(8); }
            continue;
        }
        put(c);
        to[n++] = c;
        if (c == '\n') break;
    }
    return (int)n;
}

/* The heap lies between two addresses from the linker script. */
extern char __heap_start, __heap_end;
void *_sbrk(ptrdiff_t more) {
    static char *top = &__heap_start;
    if (more > &__heap_end - top) { errno = ENOMEM; return (void *)-1; }
    char *old = top;
    top += more;
    return old;
}

/* Semihosting: asks QEMU to end, with this exit code. */
void _exit(int code) {
    uint64_t block[2] = { 0x20026, (uint32_t)code };
    register uint64_t x0 __asm__("x0") = 0x20;
    register uint64_t *x1 __asm__("x1") = block;
    __asm__ volatile("hlt 0xf000" : : "r"(x0), "r"(x1) : "memory");
    for (;;) {}
}

/* There are no files. Output goes to a terminal, so it is sent at the end of each line. */
int _close(int file) { (void)file; return -1; }
long _lseek(int file, long offset, int from) { (void)file; (void)offset; (void)from; return 0; }
int _fstat(int file, struct stat *s) { (void)file; s->st_mode = S_IFCHR; return 0; }
int _isatty(int file) { (void)file; return 1; }
int _getpid(void) { return 1; }
int _kill(int pid, int signal) { (void)pid; (void)signal; errno = EINVAL; return -1; }
void _init(void) {}
void _fini(void) {}

/* ---- the services svc #0 to svc #9 of the simulator, for start.s; the simulator has its own ---- */

/* Reads a line without its end. What does not fit is lost. */
static int line(char *to, int room) {
    char c;
    int n = 0;
    while (_read(0, &c, 1) == 1 && c != '\n') if (n < room - 1) to[n++] = c;
    to[n] = 0;
    return n;
}

/* Writes as few digits as identify the number, and an exponent only below 1e-6 and from 1e21 on. */
static void print(char *to, double v, int single) {
    char text[32];
    if (v != v) { strcpy(to, "nan"); return; }
    if (v - v != 0) { strcpy(to, v < 0 ? "-inf" : "inf"); return; }
    for (int digits = 0; digits < 17; digits++) {
        sprintf(text, "%.*e", digits, v); /* such as -1.25e+01 */
        double back = strtod(text, 0);
        if (single ? (float)back == (float)v : back == v) break;
    }
    char *c = text, digits[20];
    int n = 0;
    if (*c == '-') *to++ = *c++;
    for (; *c != 'e'; c++) if (*c != '.') digits[n++] = *c;
    int exponent = (int)strtol(c + 1, 0, 10);
    int fixed = exponent >= -6 && exponent < 21;
    int point = fixed ? exponent + 1 : 1; /* so many digits are before the point */
    for (int k = point < 1 ? point - 1 : 0; k < n || k < point; k++) {
        if (k == point && k > 0) *to++ = '.';
        *to++ = k >= 0 && k < n ? digits[k] : '0';
        if (k == point - 1 && k < 0) *to++ = '.';
    }
    *to = 0;
    if (!fixed) sprintf(to, "e%+d", exponent);
}

/* x: x0 to x30 of the caller. d0: the bits of d0, with s0 in the low half. */
void __service(int number, uint64_t *x, uint64_t d0) {
    union { uint64_t bits; float s0; double d0; } fp = { d0 };
    char text[40];
    switch (number) {
    case 0: /* a Linux system call */
        if (x[8] == 93 || x[8] == 94) exit((int)x[0]);
        if (x[8] != 64) { printf("svc #0: the simulator has no system call %ld\n", (long)x[8]); exit(1); }
        _write(1, (char *)x[1], x[2]);
        x[0] = x[2];
        return;
    case 1: text[0] = (char)x[0]; _write(1, text, 1); return;
    case 2: sprintf(text, "%ld", (long)x[0]); break;
    case 3: _write(1, (char *)x[0], strlen((char *)x[0])); return;
    case 4: sprintf(text, "0x%016lx", (unsigned long)x[0]); break;
    case 5: print(text, (double)fp.s0, 1); break;
    case 6: print(text, fp.d0, 0); break;
    case 7: _read(0, text, 1); x[0] = (uint8_t)text[0]; return;
    case 8: x[0] = (uint64_t)line((char *)x[0], (int)x[1]); return;
    case 9: line(text, sizeof text); x[0] = (uint64_t)strtol(text, 0, 10); return;
    default: printf("svc #%d is not a service\n", number); exit(1);
    }
    _write(1, text, strlen(text));
}

/* What start.s calls for all other exceptions. */
void __fault(unsigned kind, uint64_t pc, uint64_t address) {
    printf("\nException at 0x%lx: ", (unsigned long)pc);
    switch (kind) {
    case 0x00: printf("undefined instruction\n"); break;
    case 0x20: case 0x21: printf("no code can be fetched there\n"); break;
    case 0x24: case 0x25: printf("cannot access memory at 0x%lx\n", (unsigned long)address); break;
    case 0x22: printf("the program counter is not a multiple of 4\n"); break;
    case 0x26: printf("sp is not a multiple of 16\n"); break;
    default: printf("class 0x%x\n", kind);
    }
    exit(1);
}
