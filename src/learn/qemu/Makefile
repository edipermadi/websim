CC    = arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -g
QEMU  = qemu-system-arm -M mps2-an385 -nographic -semihosting
OBJS  = main.o startup.o

# rdimon.specs selects the newlib that prints through semihosting.
main.elf: $(OBJS) link.ld
	$(CC) --specs=rdimon.specs -T link.ld -o $@ $(OBJS)

%.o: %.s
	$(CC) -c -o $@ $<

# Run the program. To stop it by hand: Ctrl-A, then X.
run: main.elf
	$(QEMU) -kernel $<

# Wait for the debugger before the first instruction.
debug: main.elf
	$(QEMU) -kernel $< -S -gdb tcp:127.0.0.1:1234

# In a second terminal, while "make debug" is waiting.
gdb: main.elf
	gdb-multiarch $< -ex "target remote 127.0.0.1:1234" -ex "break main" -ex continue

clean:
	rm -f $(OBJS) main.elf

.PHONY: run debug gdb clean
