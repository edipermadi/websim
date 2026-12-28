# Needs these packages on Debian and Ubuntu:
#   make binutils-riscv64-unknown-elf qemu-system-riscv gdb-multiarch
# On older versions, QEMU is in qemu-system-misc.
# The C library is here as it is in the simulator, so there is no need for a C compiler.
CROSS = riscv64-unknown-elf-
# The code and the data of the program are far apart, which needs 1 GB of RAM. QEMU takes only what is used.
QEMU  = qemu-system-riscv32 -M virt -cpu CPU -m 1G -bios none -display none -monitor none -chardev stdio,id=serial,mux=on -serial chardev:serial -semihosting-config enable=on,chardev=serial
OBJS  = main.o start.o library.o

main.elf: $(OBJS) link.ld
	$(CROSS)ld -m elf32lriscv --no-relax --no-warn-rwx-segments -T link.ld -o $@ $(OBJS)

%.o: %.s
	$(CROSS)as -march=rv32imafdv_zicsr_zifencei_zfh_zvfh_zba_zbb_zbc_zbs_zicond -mabi=ilp32d -mno-relax -g -o $@ $<

library.o: library.s library-code.bin library-data.bin

# Run the program. Its serial port is this terminal. To stop it by hand, press Ctrl-C.
run: main.elf
	@$(QEMU) -kernel $<

# Wait for the debugger before the first instruction.
debug: main.elf
	$(QEMU) -kernel $< -S -gdb tcp:127.0.0.1:1234

# In a second terminal, while "make debug" is waiting.
gdb: main.elf
	gdb-multiarch $< -ex "target remote 127.0.0.1:1234" -ex "hbreak ENTRY" -ex continue

clean:
	rm -f $(OBJS) main.elf

.PHONY: run debug gdb clean
