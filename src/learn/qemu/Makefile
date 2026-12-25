CROSS = arm-none-eabi-
QEMU  = qemu-system-arm -M mps2-an385 -nographic -semihosting

main.elf: main.o
	$(CROSS)ld -Ttext=0 -Tdata=0x20000000 -o $@ $<

main.o: main.s
	$(CROSS)as -g -o $@ $<

# Run the program. To stop it by hand: Ctrl-A, then X.
run: main.elf
	$(QEMU) -kernel $<

# Wait for the debugger before the first instruction.
debug: main.elf
	$(QEMU) -kernel $< -S -gdb tcp:127.0.0.1:1234

# In a second terminal, while "make debug" is waiting.
gdb: main.elf
	gdb-multiarch $< -ex "target remote 127.0.0.1:1234"

clean:
	rm -f main.o main.elf

.PHONY: run debug gdb clean
