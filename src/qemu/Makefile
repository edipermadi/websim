# Needs these packages on Debian and Ubuntu:
#   make gcc-arm-none-eabi libnewlib-arm-none-eabi qemu-system-arm gdb-multiarch
CC    = arm-none-eabi-gcc CPU_FLAGS -g -Os
QEMU  = qemu-system-arm -M BOARD -display none -monitor none -serial stdio -semihosting
OBJS  = main.o startup.o syscalls.o services.o

# nano.specs selects newlib-nano, the small C library that the simulator has too.
main.elf: $(OBJS) link.ld
	$(CC) --specs=nano.specs -u _printf_float -nostartfiles -Wl,--no-warn-rwx-segments -T link.ld -o $@ $(OBJS)

%.o: %.s
	$(CC) -c -o $@ $<

%.o: %.S
	$(CC) -DPROGRAM=ENTRY -c -o $@ $<

%.o: %.c
	$(CC) -Wall -c -o $@ $<

# Run the program. Its serial port is this terminal. To stop it by hand, press Ctrl-C.
run: main.elf
	$(QEMU) -kernel $<

# Wait for the debugger before the first instruction.
debug: main.elf
	$(QEMU) -kernel $< -S -gdb tcp:127.0.0.1:1234

# In a second terminal, while "make debug" is waiting.
gdb: main.elf
	gdb-multiarch $< -ex "target remote 127.0.0.1:1234" -ex "break ENTRY" -ex continue

clean:
	rm -f $(OBJS) main.elf

.PHONY: run debug gdb clean
