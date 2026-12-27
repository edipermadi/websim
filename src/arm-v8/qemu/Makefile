# Needs these packages on Debian and Ubuntu:
#   make binutils-aarch64-linux-gnu qemu-system-arm gdb-multiarch
# The C library is here as it is in the simulator, so there is no need for a C compiler.
CROSS = aarch64-linux-gnu-
QEMU  = qemu-system-aarch64 -M virt,gic-version=2 -cpu CPU -display none -monitor none -serial stdio -semihosting
OBJS  = main.o start.o library.o

main.elf: $(OBJS) link.ld
	$(CROSS)ld --no-warn-rwx-segments -T link.ld -o $@ $(OBJS)

%.o: %.s
	$(CROSS)as -march=armv8.2-a+crypto+fp16+dotprod -g -o $@ $<

library.o: library.s library-code.bin library-data.bin

# Run the program. Its serial port is this terminal. To stop it by hand, press Ctrl-C.
run: main.elf
	$(QEMU) -kernel $<

# Wait for the debugger before the first instruction.
debug: main.elf
	$(QEMU) -kernel $< -S -gdb tcp:127.0.0.1:1234

# In a second terminal, while "make debug" is waiting.
gdb: main.elf
	gdb-multiarch $< -ex "target remote 127.0.0.1:1234" -ex "hbreak ENTRY" -ex continue

clean:
	rm -f $(OBJS) main.elf

.PHONY: run debug gdb clean
