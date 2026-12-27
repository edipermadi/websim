/* What newlib needs from the system: a serial port to print to and read from, memory for malloc, and a way to end.
   The same file is in the simulator's library, so printf runs the same code there and in QEMU. */
#include <errno.h>
#include <stdint.h>
#include <sys/stat.h>

#define REG(address) (*(volatile uint32_t *)(address))

#ifdef SIMULATOR
int on_cortex_a; /* one library serves both; the simulator fills this in */
#else
#define on_cortex_a (__ARM_ARCH_PROFILE == 'A')
#endif

/* The first serial port of QEMU's mps2 boards (Cortex-M): a CMSDK UART. */
#define CMSDK 0x40004000u
/* The first serial port of QEMU's vexpress-a15 (Cortex-A): a PL011. */
#define PL011 0x1c090000u

/* Switches the serial port on, if it is not. */
static void start(void) {
    if (on_cortex_a) {
        if (!(REG(PL011 + 0x30) & 1)) REG(PL011 + 0x30) = 0x301; /* control: UART, sender and receiver on */
    } else if ((REG(CMSDK + 0x08) & 3) != 3) {
        REG(CMSDK + 0x10) = 217; /* 25 MHz / 115200 baud */
        REG(CMSDK + 0x08) = 3;   /* control: sender and receiver on */
    }
}

static void put(char c) {
    if (on_cortex_a) {
        start();
        while (REG(PL011 + 0x18) & 0x20) {} /* flags: wait while the sender is full */
        REG(PL011) = (uint8_t)c;
    } else {
        start();
        while (REG(CMSDK + 0x04) & 1) {} /* state: wait while the sender is full */
        REG(CMSDK) = (uint8_t)c;
    }
}

int _write(int file, const char *text, int length) {
    (void)file;
    for (int k = 0; k < length; k++) put(text[k]);
    return length;
}

/* Waits for a byte. The simulator stops at yield until there is input. */
int __get(void) {
    start();
    if (on_cortex_a) {
        while (REG(PL011 + 0x18) & 0x10) __asm__("yield"); /* flags: the receiver is empty */
        return REG(PL011) & 0xff;
    }
    while (!(REG(CMSDK + 0x04) & 2)) __asm__("yield"); /* state: the receiver is not full */
    return REG(CMSDK) & 0xff;
}

/* Reads up to the end of a line and shows what is typed, since QEMU's terminal does not. */
int _read(int file, char *to, int length) {
    int n = 0;
    (void)file;
    while (n < length) {
        int c = __get();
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
    return n;
}

/* The heap lies between two addresses from the linker script. */
extern char __heap_start, __heap_end;
void *_sbrk(int more) {
    static char *top = &__heap_start;
    if (more > &__heap_end - top) { errno = ENOMEM; return (void *)-1; }
    char *old = top;
    top += more;
    return old;
}

/* Semihosting: asks QEMU to end, with this exit code. */
void _exit(int code) {
    uint32_t block[2] = { 0x20026, (uint32_t)code };
    register uint32_t r0 __asm__("r0") = 0x20;
    register uint32_t *r1 __asm__("r1") = block;
    if (on_cortex_a) {
#ifdef __thumb__
        __asm__ volatile("svc 0xab" : : "r"(r0), "r"(r1) : "memory", "lr");
#else
        __asm__ volatile("svc 0x123456" : : "r"(r0), "r"(r1) : "memory", "lr");
#endif
    }
#if !defined(__ARM_ARCH_PROFILE) || __ARM_ARCH_PROFILE == 'M'
    else __asm__ volatile("bkpt 0xab" : : "r"(r0), "r"(r1) : "memory");
#endif
    for (;;) {}
}

/* There are no files. Output goes to a terminal, so it is sent at the end of each line. */
int _close(int file) { (void)file; return -1; }
int _lseek(int file, int offset, int from) { (void)file; (void)offset; (void)from; return 0; }
int _fstat(int file, struct stat *s) { (void)file; s->st_mode = S_IFCHR; return 0; }
int _isatty(int file) { (void)file; return 1; }
int _getpid(void) { return 1; }
int _kill(int pid, int signal) { (void)pid; (void)signal; errno = EINVAL; return -1; }
void _init(void) {}
void _fini(void) {}
