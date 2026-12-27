/* What newlib needs from the system: a serial port to print to, memory for malloc, and a way to end.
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

static void put(char c) {
    if (on_cortex_a) {
        if (!(REG(PL011 + 0x30) & 1)) REG(PL011 + 0x30) = 0x301; /* control: UART, sender and receiver on */
        while (REG(PL011 + 0x18) & 0x20) {}                     /* flags: wait while the sender is full */
        REG(PL011) = (uint8_t)c;
    } else {
        if (!(REG(CMSDK + 0x08) & 1)) {
            REG(CMSDK + 0x10) = 217; /* 25 MHz / 115200 baud */
            REG(CMSDK + 0x08) = 1;   /* control: sender on */
        }
        while (REG(CMSDK + 0x04) & 1) {} /* state: wait while the sender is full */
        REG(CMSDK) = (uint8_t)c;
    }
}

int _write(int file, const char *text, int length) {
    (void)file;
    for (int k = 0; k < length; k++) put(text[k]);
    return length;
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

/* There are no files and no input. Output goes to a terminal, so it is sent at the end of each line. */
int _read(int file, char *to, int length) { (void)file; (void)to; (void)length; return 0; }
int _close(int file) { (void)file; return -1; }
int _lseek(int file, int offset, int from) { (void)file; (void)offset; (void)from; return 0; }
int _fstat(int file, struct stat *s) { (void)file; s->st_mode = S_IFCHR; return 0; }
int _isatty(int file) { (void)file; return 1; }
int _getpid(void) { return 1; }
int _kill(int pid, int signal) { (void)pid; (void)signal; errno = EINVAL; return -1; }
void _init(void) {}
void _fini(void) {}
