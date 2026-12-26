import type { Block } from '../thumb2/types'
import { armDemo, demo } from './frame'

/** For each lesson: where real programs need what it teaches. Shown before the questions and exercises. */
export const USES: Record<string, Block[]> = {
  'first-program': [
    '**A sign of life.** A new circuit board often has no screen. The first thing its program does is send a character or two over a cable. If they arrive, the processor, its clock and the cable all work. Each letter is a [[mov]] and an [[svc]]:',
    demo("movs r0, #'O'\nsvc #1                  @ print O\nmovs r0, #'K'\nsvc #1                  @ print K\nsvc #0"),
  ],
  arithmetic: [
    '**Reading a thermometer chip.** Many sensors do not give degrees, but a raw number. The data sheet says how to convert it, for example: multiply by 5, then subtract 400 to get tenths of a degree.',
    demo('movs r0, #130           @ the raw number\nmovs r1, #5\nmul r0, r0, r1          @ r0 = 650\nsubs r0, r0, #400       @ r0 = 250\nsvc #2                  @ print 250\nsvc #0'),
    '250 tenths are 25.0 degrees. **What is left** is the use of `rsb`: with 35 percent of a battery used, `rsb r0, r0, #100` gives the 65 that remain.',
  ],
  numbers: [
    '**Error codes.** Functions often return a useful number if they succeed and a negative one if they fail. Linux returns -2 for "file not found". In a debugger you see it as `0xfffffffe`, so it helps to recognise small negative numbers in hexadecimal.',
    demo('mvn r0, #1              @ r0 = -2\nsvc #4                  @ print 0xfffffffe\nsvc #0'),
    'Hexadecimal is also the usual way to write addresses and colours, because two digits are exactly one byte.',
  ],
  masks: [
    '**Switching lamps.** On a microcontroller, each bit of a hardware register controls one pin. To switch one lamp without disturbing the others, you change a single bit. Here `r4` stands for the register, with a green lamp on bit 5 and a red one on bit 6:',
    demo('movs r4, #0x03          @ other pins in use\norr r4, r4, #(1 << 5)   @ r4 = 0x23\norr r4, r4, #(1 << 6)   @ r4 = 0x63\nbic r4, r4, #(1 << 5)   @ r4 = 0x43\neor r4, r4, #(1 << 6)   @ r4 = 0x03\nsvc #0'),
    '`orr` switches on, `bic` off, and `eor` changes over, as for blinking. The two lowest bits never changed.',
  ],
  shifts: [
    '**Unpacking a time.** Memory cards store the time of a file in 16 bits: 5 for the hour, 6 for the minute and 5 for the seconds divided by two. [[ubfx]] takes each part out, and a shift doubles the seconds:',
    demo('movw r4, #0x6caf        @ the packed time\nubfx r0, r4, #11, #5    @ r0 = 13\nubfx r1, r4, #5, #6     @ r1 = 37\nubfx r2, r4, #0, #5     @ r2 = 15\nlsls r2, r2, #1         @ r2 = 30\nsvc #0'),
    'The file was written at 13:37:30.',
  ],
  branches: [
    '**A thermostat.** It switches the heating on below 19 degrees and off above 21. In between it changes nothing, so that it does not switch all the time. That is two comparisons and two branches:',
    demo("movs r0, #17            @ temperature\nmovs r4, #0             @ heating: 0 is off\ncmp r0, #19\nblt cold\ncmp r0, #21\nble done\nmovs r4, #0             @ too warm\nb done\ncold:\nmovs r4, #1             @ r4 = 1\ndone:\nmov r0, r4\nsvc #2                  @ print 1\nsvc #0"),
    'Try other temperatures in the simulator.',
  ],
  loops: [
    '**Waiting for hardware.** A program that sends data must wait until the device is ready. It reads a status again and again until a bit is set. This is called **polling**. Here a number that counts up plays the device, and bit 3 means ready:',
    demo('movs r1, #0             @ rounds\nwaiting:\nadds r1, r1, #1         @ read the status\ntst r1, #(1 << 3)\nbeq waiting             @ not ready yet\nmov r0, r1\nsvc #2                  @ print 8\nsvc #0'),
    'Real programs also count the rounds and give up after a while, in case the device is broken.',
  ],
  division: [
    '**Showing a duration.** A film lasts 135 minutes. People want to read 2:15. The quotient by 60 is the hours, and the remainder is the minutes:',
    demo("movs r4, #135\nmovs r1, #60\nudiv r5, r4, r1         @ r5 = 2\nmls r6, r5, r1, r4      @ r6 = 15\nmov r0, r5\nsvc #2                  @ print 2\nmovs r0, #':'\nsvc #1                  @ print :\nmov r0, r6\nsvc #2                  @ print 15\nsvc #0"),
  ],
  it: [
    '**A ring buffer.** Data from a cable is kept in a small array that is used in circles: after the last place comes the first again. Every received byte moves the position on, so this runs often. A conditional `mov` does it without a branch:',
    demo('movs r0, #7             @ position in a buffer of 8\nadds r0, r0, #1\ncmp r0, #8\nit eq\nmoveq r0, #0            @ r0 = 0\nsvc #0'),
  ],
  flags: [
    '**Measuring time.** A millisecond counter wraps to 0 after 49.7 days. Is a measurement across that moment wrong? No: subtraction wraps too, and the difference is still right. Here the start was 16 ms before the wrap, and now is 16 ms after it:',
    demo('mvn r1, #15             @ r1 = 0xfffffff0\nmovs r0, #16            @ now\nsubs r0, r0, r1         @ r0 = 32\nsvc #0'),
    'So always compare the **difference** with the waiting time. Comparing the two times themselves fails at the wrap. Aircraft and servers have had to be restarted because of this mistake.',
  ],
  'find-bugs': [
    '**A small test.** Professionals do not only hunt bugs, they set traps for them. Call your function with an input whose result you know, and compare. Keep such a check beside the code, and run it after every change:',
    demo("movs r0, #9\nbl half\ncmp r0, #4              @ what we expect\nbne wrong\nmovs r0, #'+'\nsvc #1                  @ print +\nsvc #0\nwrong:\nmovs r0, #'-'\nsvc #1\nsvc #0\n\nhalf:\nlsrs r0, r0, #1\nbx lr"),
    'Good inputs are the extremes: 0, 1, the largest number, and a negative one.',
  ],
  memory: [
    '**A high score.** It must outlive the function that sets it, so it lives in memory. After each game the program loads it, compares, and stores only if the new score is better:',
    demo('movs r0, #75            @ the new score\nldr r1, =best\nldr r2, [r1]            @ r2 = 60\ncmp r0, r2\nble keep\nstr r0, [r1]\nkeep:\nldr r0, [r1]\nsvc #2                  @ print 75\nsvc #0\n\n.data\nbest: .word 60'),
  ],
  constants: [
    '**Starting a serial port.** A driver for a cable connection needs constants of every kind, and each is best loaded in its own way:',
    demo('movs r0, #13            @ r0 = 13\nmov r1, #0x40000000     @ r1 = 0x40000000\nmovw r2, #0x200c        @ r2 = 0x200c\nldr r3, =115200         @ r3 = 115200\nmovw r4, #0x4400        @ r4 = 0x4400\nmovt r4, #0x4000        @ r4 = 0x40004400\nsvc #0'),
    { table: [['Value', 'What it is', 'Way, and why'],
      ['13', 'the code that ends a line', 'immediate: below 256'],
      ['`0x40000000`', 'where the devices begin in memory', 'shifted immediate: a single 1 bit'],
      ['`0x200c`', 'settings: three separate bits', '`movw`: 16 bits, but the ones are too far apart for 8'],
      ['115200', 'the speed of the connection', 'pool: it fits nothing else, and speed does not matter here'],
      ['`0x40004400`', 'the address of the port', 'two halves: no memory access, good in a driver that runs often']] },
    '**Several registers of one device.** Load the base address once and use offsets: `str r0, [r4, #8]`, `str r1, [r4, #12]`. One constant then serves for all of them.',
  ],
  sizes: [
    '**Reading a sound file.** The header of a WAV file mixes sizes: the number of channels takes 16 bits, and the sampling rate 32. Each field needs the load that matches it. A `ldr` for the first would also pick up its neighbour.',
    demo('ldr r4, =header\nldrh r0, [r4, #2]       @ r0 = 2\nldr r1, [r4, #4]        @ r1 = 44100\nldr r2, [r4]            @ r2 = 0x00020001\nsvc #0\n\n.data\nheader: .hword 1, 2     @ format, channels\n.word 44100'),
    'The last load shows the mistake: format and channels in one number.',
  ],
  arrays: [
    '**Calming a sensor.** A single reading jumps around. Programs keep the last few in an array and use their average. Four readings make the division a simple shift:',
    demo('ldr r1, =readings\nmovs r2, #4\nmovs r0, #0\n1:\nldr r3, [r1], #4\nadds r0, r0, r3\nsubs r2, r2, #1\nbne 1b\nlsrs r0, r0, #2         @ r0 = 21\nsvc #2                  @ print 21\nsvc #0\n\n.data\nreadings: .word 20, 24, 19, 21'),
  ],
  'array-sizes': [
    '**Dimming a lamp.** Eyes do not see brightness evenly, so a lamp at half power looks almost fully on. Devices correct this with a table of bytes: the wanted brightness is the index, and the byte there is the power. One load replaces a difficult calculation:',
    demo('movs r0, #4             @ brightness, 0 to 7\nldr r1, =power\nldrb r0, [r1, r0]       @ r0 = 74\nsvc #0\n\n.data\npower: .byte 0, 3, 16, 40, 74, 122, 182, 255'),
    'Such **lookup tables** also give sine values for motors and sounds, and letters for display segments.',
  ],
  strings: [
    '**Understanding a command.** A device that takes commands as text must compare strings. Two strings are equal if all their bytes are, up to and including the 0 at the end:',
    demo('ldr r0, =typed\nldr r1, =known\n1:\nldrb r2, [r0], #1\nldrb r3, [r1], #1\ncmp r2, r3\nbne different\ncmp r2, #0\nbne 1b\nmovs r0, #1             @ r0 = 1\nsvc #0\ndifferent:\nmovs r0, #0\nsvc #0\n\n.data\ntyped: .asciz "start"\nknown: .asciz "start"'),
    'This is what `strcmp` does in C. Change a letter in `typed` and step through it again.',
  ],
  structures: [
    '**Moving something in a game.** Position and speed belong together, so they form a structure. Each picture of the game adds the speed to the position. One pointer is enough to reach all four fields:',
    demo('ldr r0, =ball\nldr r1, [r0]            @ x\nldr r2, [r0, #8]        @ speed in x\nadds r1, r1, r2         @ r1 = 103\nstr r1, [r0]\nldr r1, [r0, #4]        @ y\nldr r2, [r0, #12]       @ speed in y\nadds r1, r1, r2         @ r1 = 48\nstr r1, [r0, #4]\nsvc #0\n\n.data\nball: .word 100, 50, 3, -2'),
    'With a second ball, the same code works with another address in `r0`. **Linked lists** are used where the number of items changes all the time, for example for the tasks an operating system is running.',
  ],
  'struct-arrays': [
    '**What is due next?** A heating controller has a list of events, each with a minute of the day and an action. It looks for the first one after now. An event takes 8 bytes, so that is the step:',
    demo("ldr r1, =events\nldr r2, =480            @ now: 8:00\n1:\nldr r3, [r1], #8\ncmp r3, r2\nblo 1b                  @ already past\nldr r0, [r1, #-4]       @ the action of that event\nsvc #1                  @ print D\nsvc #0\n\n.data\nevents:\n.word 390, 'H'           @ 6:30: heat\n.word 510, 'D'           @ 8:30: day off\n.word 1020, 'H'          @ 17:00: heat\n.word 0xffffffff, '?'    @ end of the list"),
    'The last entry has the largest possible time, so the search always ends.',
  ],
  functions: [
    '**One place for one job.** Printing a number followed by a space is needed all over a program. As a function it is written once, and a change, say to a comma, is made once:',
    demo("movs r0, #10\nbl show\nmovs r0, #20\nbl show\nsvc #0\n\n@ prints r0 and a comma\nshow:\nsvc #2                  @ print 10,20,\nmovs r0, #','\nsvc #1\nbx lr"),
  ],
  stack: [
    '**Turning things around.** What you push last comes back first. That is just what is needed to reverse something. This prints a text backwards. The 0 pushed at the start marks the end:',
    demo('ldr r1, =text\nmovs r0, #0\npush {r0}               @ marks the end\n1:\nldrb r0, [r1], #1\ncbz r0, 2f\npush {r0}\nb 1b\n2:\npop {r0}\ncbz r0, 3f\nsvc #1                  @ print pots\nb 2b\n3:\nsvc #0\n\n.data\ntext: .asciz "stop"'),
    'The Undo command of an editor works the same way: each change is pushed, and Undo pops the latest one.',
  ],
  'stack-variables': [
    '**A buffer for a moment.** To print a clock time, a function first builds the text. It needs the memory only until the text is printed, so it takes it from the stack:',
    demo("sub sp, sp, #8          @ room for the text\nmovs r0, #'0'\nstrb r0, [sp]\nmovs r0, #'7'\nstrb r0, [sp, #1]\nmovs r0, #'h'\nstrb r0, [sp, #2]\nmovs r0, #0\nstrb r0, [sp, #3]       @ ends the text\nmov r0, sp              @ the address of the text\nsvc #3                  @ print 07h\nadd sp, sp, #8\nsvc #0"),
    'Never return the address of such a buffer. After the function ends, the next call overwrites it.',
  ],
  recursion: [
    '**Walking through a tree.** Folders contain folders, and so do menus, web pages and the inside of a compiler. Code for a tree is short if it calls itself for each branch. Here a node is a value and the addresses of two more nodes, or 0. The function adds up the whole tree:',
    demo('ldr r0, =root\nbl total\nsvc #2                  @ print 60\nsvc #0\n\n@ r0 = sum of the tree at r0\ntotal:\ncbz r0, 1f\npush {r4, r5, r6, lr}\nmov r4, r0\nldr r0, [r4, #4]\nbl total                @ left branch\nmov r5, r0\nldr r0, [r4, #8]\nbl total                @ right branch\nldr r1, [r4]\nadds r0, r0, r5\nadds r0, r0, r1\npop {r4, r5, r6, pc}\n1:\nbx lr\n\n.data\nroot: .word 10, one, two\none: .word 20, 0, 0\ntwo: .word 25, 0, three\nthree: .word 5, 0, 0'),
  ],
  'function-pointers': [
    '**Starting up in steps.** When a device is switched on, each part must be prepared: clock, screen, network. A list of function addresses holds the steps. The loop that runs them never changes. To add a step, you add an address to the list:',
    demo("ldr r4, =steps\n1:\nldr r3, [r4], #4\ncbz r3, 2f              @ end of the list\nblx r3\nb 1b\n2:\nsvc #0\n\n.thumb_func\nclock:\nmovs r0, #'C'\nsvc #1                  @ print C\nbx lr\n.thumb_func\nscreen:\nmovs r0, #'S'\nsvc #1                  @ print S\nbx lr\n\n.data\nsteps: .word clock, screen, 0"),
    'The start-up code of C and C++ programs contains exactly such a list.',
  ],
  'find-more-bugs': [
    '**A canary.** Writing past the end of a buffer is the most dangerous bug of all, as attackers use it to take over programs. A simple guard is a known number placed just behind the buffer. If it changes, something wrote too far. Compilers do this automatically, and call the number a canary, after the birds that warned miners of gas:',
    demo("ldr r1, =buffer\nmovs r0, #'x'\nmovs r2, #5             @ one byte too many\n1:\nstrb r0, [r1], #1\nsubs r2, r2, #1\nbne 1b\nldr r1, =guard\nldr r0, [r1]\nldr r1, =0x5afe5afe\ncmp r0, r1\nbeq fine\nmovs r0, #'!'\nsvc #1                  @ print !\nfine:\nsvc #0\n\n.data\nbuffer: .byte 0, 0, 0, 0\nguard: .word 0x5afe5afe"),
  ],
  'wide-numbers': [
    '**Time that does not wrap.** Milliseconds in 32 bits last for 49.7 days. A server runs for years, so it counts in 64 bits. How many milliseconds are 50 days? The product no longer fits in one register, so use [[umull]]:',
    demo('movs r2, #50\nldr r3, =86400000       @ ms in a day\numull r0, r1, r2, r3    @ r1 = 1\nsvc #0'),
    'The answer is 1 × 2³² + 25,032,704, or 4,320,000,000. File sizes above 4 GB and amounts of money in cents need 64 bits for the same reason.',
  ],
  'bit-tricks': [
    '**Rounding up to a block.** Memory is handed out in blocks, for example of 8 bytes. A request for 13 bytes gets 16. Add 7, then clear the lowest 3 bits. This works for every power of two, without a division:',
    demo('movs r0, #13\nadds r0, r0, #7\nbic r0, r0, #7          @ r0 = 16\nsvc #0'),
    '**Finding work.** An operating system keeps a bit for each priority that has something to do. [[clz]] finds the highest one in a single step, however many there are:',
    demo('movs r0, #0x2c          @ priorities 2, 3 and 5\nclz r0, r0\nrsb r0, r0, #31         @ r0 = 5\nsvc #0'),
  ],
  'code-size': [
    '**Fitting into a small chip.** The cheapest microcontrollers have 16 KB of memory for code. A few bytes saved in a pattern that occurs hundreds of times decide whether the program fits. Clearing three fields of a structure takes 6 bytes with `str`, but only 2 with [[stm]]:',
    demo('ldr r3, =state\nmovs r0, #0\nmovs r1, #0\nmovs r2, #0\nstmia r3!, {r0, r1, r2}\nldr r0, [r3, #-4]       @ r0 = 0\nsvc #0\n\n.data\nstate: .word 7, 8, 9'),
    'Smaller code is often faster too, because fetching it from flash memory takes time.',
  ],
  projects: [
    '**A line in a log.** Almost every device reports what it does, in lines such as `T=21`. A label comes from memory, and a number is turned into digits. The second project below is the function that does the second part; here `svc #2` stands in for it:',
    demo("ldr r0, =label\nsvc #3                  @ print T=\nmovs r0, #21\nsvc #2                  @ print 21\nsvc #0\n\n.data\nlabel: .asciz \"T=\""),
    'Reading numbers is needed for settings that a user types in. Sorting is needed for tables, for finding the middle value, and before a fast search.',
  ],
  'making-values': [
    '**Texts that never change.** Messages can stay with the code, in flash memory, and so take no RAM. [[adr]] gives their address with one instruction and no constant:',
    demo('adr r0, message\nsvc #3                  @ print ready\nsvc #0\n\n.align 2\nmessage: .asciz "ready"\n.align 1'),
    '**The upper half only.** Two devices of the same kind often have addresses that differ only in the upper half. With one address in the register, a single [[movt]] gives the other.',
    demo('movw r0, #0x3800\nmovt r0, #0x4000        @ r0 = 0x40003800\nmovt r0, #0x4001        @ r0 = 0x40013800\nsvc #0'),
  ],
  rotations: [
    '**A parity bit.** Some connections send one extra bit with each byte, chosen so that the number of ones is even. If a single bit gets lost on the way, the receiver notices. To find out whether a number of ones is odd, fold the value onto itself again and again:',
    demo('movs r0, #0x57          @ 0101 0111: five ones\neor r0, r0, r0, lsr #4\neor r0, r0, r0, lsr #2\neor r0, r0, r0, lsr #1\nand r0, r0, #1          @ r0 = 1\nsvc #0'),
    '**Mixing bits.** Encryption and hash functions use `ror` in large numbers, because it moves every bit and loses none. This line is one of the steps of SHA-256:',
    demo('movs r1, #1\nror r0, r1, #2\neor r0, r0, r1, ror #13\neor r0, r0, r1, ror #22 @ r0 = 0x40080400\nsvc #0'),
  ],
  'more-tests': [
    '**Did it fail?** Many functions return -1 for "failed". The test for it is a `cmn` with 1, though you will usually write `cmp r0, #-1` and leave the rest to the assembler:',
    demo("bl find\ncmn r0, #1              @ was it -1?\nbeq failed\nsvc #0\nfailed:\nmovs r0, #'E'\nsvc #1                  @ print E\nsvc #0\n\nfind:\nmov r0, #-1             @ nothing found\nbx lr"),
    '**A state machine.** A washing machine is filling, washing or spinning. The current state is a number, and [[tbb]] jumps to the code for it in one step. The time is the same for 3 states or 30.',
  ],
  widening: [
    '**A motion sensor.** Such a chip delivers 12-bit signed numbers, one for each direction, in the lower part of a halfword. The upper 4 bits hold something else. [[sbfx]] cuts out the number and gets its sign right in one step:',
    demo('movw r4, #0x5f38        @ from the sensor\nubfx r0, r4, #12, #4    @ r0 = 5\nsbfx r1, r4, #0, #12    @ r1 = -200\nsvc #0'),
    '**Setting one field.** A device register may hold a speed in bits 4 to 7. [[bfi]] writes a new one without disturbing the settings around it:',
    demo('movw r0, #0xa3c1        @ the old settings\nmovs r1, #9             @ the new speed\nbfi r0, r1, #4, #4      @ r0 = 0xa391\nsvc #0'),
  ],
  'byte-order': [
    '**An internet address.** Network packets carry addresses such as 192.168.0.1 as four bytes, highest first. After a load the order is reversed. [[rev]] repairs it, and then ranges can be compared as numbers. Does this address belong to the home network 192.168.0.0 to 192.168.255.255?',
    demo('ldr r1, =packet\nldr r0, [r1]            @ r0 = 0x0100a8c0\nrev r0, r0              @ r0 = 0xc0a80001\nlsrs r1, r0, #16        @ the first two bytes\nmovw r2, #0xc0a8\ncmp r1, r2\nite eq\nmoveq r0, #1            @ r0 = 1\nmovne r0, #0\nsvc #0\n\n.data\npacket: .byte 192, 168, 0, 1'),
  ],
  'long-multiply': [
    '**Measuring a voltage.** A converter gives 0 to 4095 for 0 to 3.3 volts. The voltage in millionths is number × 3,300,000 ÷ 4096. The product can exceed 32 bits, although the final result does not. So multiply long, then shift by 12 across both halves:',
    demo('movw r0, #4095          @ from the converter\nldr r1, =3300000\numull r2, r3, r0, r1\nlsr r0, r2, #12\norr r0, r0, r3, lsl #20 @ r0 = 3299194\nsvc #0'),
    'With `mul`, large readings would silently give nonsense, while small ones work. Such bugs survive many tests.',
  ],
  'every-load': [
    '**Drawing a line.** On a small colour screen each pixel is a halfword in memory. A horizontal line is a row of `strh` with a step of 2. The same loop with `str` would write two pixels at once:',
    demo('ldr r1, =screen\nmovw r0, #0xf800        @ red\nmovs r2, #3             @ three pixels\n1:\nstrh r0, [r1], #2\nsubs r2, r2, #1\nbne 1b\nldr r0, =screen\nldr r3, [r0, #4]        @ r3 = 0x0000f800\nsvc #0\n\n.data\nscreen: .fill 4, 2, 0'),
    { table: [['Form', 'Typical use'], ['`[r1, #8]`', 'a field of a structure, or a variable on the stack'], ['`[r1, r2, lsl #2]`', 'an array element by its index'], ['`[r1], #4`', 'walking through an array'], ['`[r1, #4]!`', 'the same, if the pointer starts one element early'], ['`ldrd`, `strd`', '64-bit numbers, or two fields at once']] },
  ],
  interrupts: [
    { table: [['Event', 'What the handler does'], ['a timer fires', 'counts milliseconds, so that the program knows the time'], ['a byte arrives', 'stores it in a ring buffer before the next one overwrites it'], ['a button is pressed', 'notes it, so that a short press is not missed'], ['a motor hits its end switch', 'stops the motor at once'], ['the program crashes', 'saves the registers for a report and restarts']] },
    '**Saving power.** A sensor that runs for years on one battery sleeps nearly all the time. A timer wakes it once a minute. It measures, sends, and executes `wfi` again. Without interrupts it would have to stay awake and look at the clock.',
  ],
  'system-instructions': [
    '**How much stack is used?** If the stack grows into the variables, a program fails in strange ways. So programs measure it. [[mrs]] reads the stack pointer, and the distance from the top tells how much is in use:',
    demo('push {r4, r5, r6, lr}\nmrs r0, msp             @ r0 = 0x2000fff0\nldr r1, =0x20010000     @ the top\nsubs r0, r1, r0         @ r0 = 16\npop {r4, r5, r6, lr}\nsvc #0'),
    '**Who called?** One handler can serve several exceptions. `mrs r0, ipsr` tells it which one is running. Crash reports begin with this number.',
  ],
  atomics: [
    '**Event flags.** Several interrupt handlers report events by setting bits in one word, and the main program reacts to them. If two handlers did a plain load, `orr` and store, one bit could get lost. With exclusive access none is:',
    demo('ldr r1, =events\n1:\nldrex r0, [r1]\norr r0, r0, #(1 << 4)   @ a byte has arrived\nstrex r2, r0, [r1]      @ r2 = 0\ncmp r2, #0\nbne 1b\nldr r0, [r1]            @ r0 = 0x11\nsvc #0\n\n.data\nevents: .word 1'),
    'Other uses are counting how many parts of a program still need a piece of memory, and queues between two processors.',
  ],
  saturation: [
    '**Mixing two sounds.** Two loud samples can add up to more than 16 bits hold. Stored as they are, 40000 would turn into -25536, which you hear as a loud click. Limited to 32767, it is slightly distorted, and hardly anyone notices:',
    demo('movw r0, #30000\nmovw r1, #10000\nadd r0, r0, r1          @ r0 = 40000\nsxth r2, r0             @ r2 = -25536\nssat r0, #16, r0        @ r0 = 32767\nsvc #0'),
    '**Controlling a motor.** The calculated power may exceed what the motor can take. `usat` keeps it between 0 and the maximum.',
  ],
  'packed-bytes': [
    '**Fading between two pictures.** Halfway through a fade, each pixel is the average of the two pictures. `uhadd8` computes four of them at once, and no sum can overflow:',
    demo('ldr r0, =0x00406080     @ four pixels of one picture\nldr r1, =0x80808080     @ and of the other\nuhadd8 r0, r0, r1       @ r0 = 0x40607080\nsvc #0'),
    { table: [['Instruction', 'Typical use'], ['`uqadd8`', 'making a picture brighter'], ['`uqsub8`', 'making it darker, or removing a background'], ['`usub8` and `sel`', 'the larger or smaller of two bytes'], ['`usad8`', 'finding out where a part of a video has moved']] },
  ],
  'packed-halfwords': [
    '**Removing an offset.** A microphone often delivers samples that are all a little too high. The program subtracts that offset from the left and right channel at once, and saturates to be safe:',
    demo('ldr r0, =0x0064ffce     @ right 100, left -50\nldr r1, =0x000a000a     @ offset 10 in both\nqsub16 r0, r0, r1       @ r0 = 0x005affc4\nsvc #0'),
    'The result is 90 and -60. **Radio** receivers use the crosswise forms: a received signal is a stream of complex numbers.',
  ],
  'halfword-multiply': [
    '**A smoothing filter.** To calm a jumpy signal, move the old value only a part of the way toward each new one: y = y + (x - y) × k. With k = 1/4, `smlawb` does the multiplication and the addition in one step. The factor is `0x4000`, because `smlawb` divides by 65536:',
    demo('movw r0, #1000          @ y, the smooth value\nmovw r1, #2000          @ x, the new reading\nmovw r2, #0x4000\nsubs r1, r1, r0\nsmlawb r0, r1, r2, r0   @ r0 = 1250\nsvc #0'),
    'This tiny filter is in thermometers, scales and touch screens, and turns down the high tones in sound.',
  ],
  'dual-multiply': [
    '**How strong is a signal?** A radio sample is a pair of numbers, and its strength is the sum of their squares. That is one instruction with the register multiplied by itself:',
    demo('ldr r0, =0x00040003     @ 4 and 3\nsmuad r0, r0, r0        @ r0 = 25\nsvc #0'),
    { table: [['Family', 'Typical use'], ['`smlad`', 'filters for sound, and small neural networks'], ['`smlald`', 'the same with many samples, where 32 bits overflow'], ['`smusd`, `smuadx`', 'radio, and finding the tones in a sound (FFT)'], ['`smmul`', 'fractions in 32 bits, such as high-quality sound'], ['`umaal`', 'the large numbers behind secure web pages']] },
  ],
  floats: [
    '**Measuring a battery.** The converter from an earlier lesson gives 0 to 4095. With floats the formula can stay as it stands in the data sheet: volts = number × 3.3 ÷ 4096. There is no scaling to think about:',
    demo('vldr s0, reading\nvldr s1, volts\nvmul.f32 s0, s0, s1\nvldr s1, steps\nvdiv.f32 s0, s0, s1     @ s0 = 1.65\nsvc #5                  @ print 1.65\nsvc #0\n\n.align 2\nreading: .float 2048.0\nvolts: .float 3.3\nsteps: .float 4096.0'),
  ],
  'float-decisions': [
    '**The rest position of a joystick.** A released joystick never reports exactly 0. A game would drift slowly to one side. So small values count as 0. [[vabs]] makes one comparison enough for both directions:',
    demo('vldr s0, stick\nvmov.f32 s1, #0.125     @ the limit\nvabs.f32 s2, s0\nvcmp.f32 s2, s1\nvmrs apsr_nzcv, fpscr\nit mi\nvsubmi.f32 s0, s0, s0   @ s0 = 0.0\nsvc #0\n\n.align 2\nstick: .float -0.04'),
    '**Broken sensors.** Drivers often return NaN if a sensor does not answer. Test for it with `vs` before you use the value, or it will spread through all later results.',
  ],
  'float-convert': [
    '**Showing a decimal place.** A display takes only digits. To show 21.57 degrees with one place, multiply by 10, round to an integer, and split that integer:',
    demo("vldr s0, degrees\nvmov.f32 s1, #10.0\nvmul.f32 s0, s0, s1\nvcvtr.s32.f32 s0, s0\nvmov r4, s0             @ r4 = 216\nmovs r1, #10\nudiv r0, r4, r1\nmls r4, r0, r1, r4\nsvc #2                  @ print 21\nmovs r0, #'.'\nsvc #1                  @ print .\nmov r0, r4\nsvc #2                  @ print 6\nsvc #0\n\n.align 2\ndegrees: .float 21.57"),
  ],
  'float-memory': [
    '**The length of a vector.** A phone measures acceleration in three directions. The length of the three together tells how hard it is shaken, whichever way it is held. `vldm` loads all three at once:',
    demo('ldr r0, =motion\nvldm r0, {s1-s3}\nvmul.f32 s0, s1, s1\nvmla.f32 s0, s2, s2\nvmla.f32 s0, s3, s3\nvsqrt.f32 s0, s0        @ s0 = 3.0\nsvc #0\n\n.data\nmotion: .float 1.0, 2.0, 2.0'),
  ],
  fused: [
    '**Going from one value to another.** Animations, sound and charts all need values in between: start + part × (end - start). At a quarter of the way from 10 to 20 that is 12.5. After the subtraction, one [[vfma]] does the rest:',
    demo('vmov.f32 s0, #10.0      @ start\nvmov.f32 s1, #20.0      @ end\nvmov.f32 s2, #0.25      @ part of the way\nvsub.f32 s1, s1, s0\nvfma.f32 s0, s1, s2     @ s0 = 12.5\nsvc #0'),
  ],
  doubles: [
    '**A place on Earth.** Satellite navigation gives positions in degrees. Single precision has 24 bits, so near 100 degrees the steps are about 0.0000076 degrees, or nearly a metre. For surveying or adding up a long route, that is too coarse. Adding a step of a millionth of a degree shows it:',
    demo('.cpu cortex-m7\nvldr d0, place\nvldr d1, step\nvcvt.f32.f64 s4, d0\nvcvt.f32.f64 s5, d1\nvadd.f64 d0, d0, d1\nsvc #6                  @ print 100.000001\nvadd.f32 s0, s4, s5\nsvc #5                  @ print 100\nsvc #0\n\n.align 3\nplace: .double 100.0\nstep: .double 0.000001'),
    'The single-precision position did not move at all.',
  ],
  'arm-state': [
    '**Where ARM code runs today.** After power-on, many Cortex-A processors begin in ARM state, so their first instructions, which set up the stack and memory, are ARM code. Clearing the variables is one of those first jobs. In C, `.bss` must be zero before `main` runs:',
    armDemo('ldr r1, =start\nldr r2, =end\nmov r0, #0\n1:\nstr r0, [r1], #4\ncmp r1, r2\nblo 1b\nldr r3, [r2, #-4]       @ r3 = 0\nsvc #0\n\n.data\nstart: .word 5, 6, 7\nend:'),
  ],
  'arm-conditions': [
    '**Limiting a pixel.** Picture code limits results to 0 to 255 for every pixel. Branches would be guessed wrong often, as pixels are unpredictable. Two comparisons and two conditional moves always take the same time:',
    armDemo('ldr r0, =300\ncmp r0, #0\nmovlt r0, #0\ncmp r0, #255\nmovgt r0, #255          @ r0 = 255\nsvc #0'),
    'Code for secret keys is written without branches for another reason: its timing must not reveal the data.',
  ],
  'arm-operand': [
    '**Finding a record.** The records of an array have 12 bytes each. The address of number i is base + 12 × i. Because 12 is 8 + 4, two additions with shifts do it without a multiplication:',
    armDemo('mov r1, #0x20000000     @ base\nmov r2, #3              @ which record\nadd r0, r1, r2, lsl #3\nadd r0, r0, r2, lsl #2  @ r0 = 0x20000024\nsvc #0'),
    'Compilers do the same for sizes such as 3, 5, 6, 9, 10 and 12.',
  ],
  'arm-blocks': [
    '**Switching tasks.** An operating system stops one task and continues another. It stores the registers of the first in memory and loads those of the second. Block transfers do it in two instructions:',
    armDemo('mov r4, #1              @ task A is running\nmov r5, #2\nldr r0, =task_a\nldr r1, =task_b\nstmia r0, {r4-r11}      @ put A away\nldmia r1, {r4-r11}      @ r4 = 100\nldr r2, [r0, #4]        @ r2 = 2\nsvc #0\n\n.data\ntask_a: .fill 8, 4, 0\ntask_b: .word 100, 101, 102, 103, 104, 105, 106, 107'),
  ],
  'arm-only': [
    '**Looking at stacked arguments.** The fifth and later arguments of a function lie on the stack. If the function has pushed one register, they start one word above `sp`. [[ldmib]] skips that word and loads them without changing `sp`:',
    armDemo('mov r0, #50             @ fifth argument\nmov r1, #60             @ sixth argument\npush {r0, r1}\npush {r4}               @ saved by the function\nldmib sp, {r2, r3}      @ r3 = 60\npop {r4}\nadd sp, sp, #8\nsvc #0'),
    '`swp` and `bxj` are for reading old code. `setend` was used by programs that read a lot of network data.',
  ],
  'thumb-only': [
    '**Looking for a zero byte.** A string function is faster if it reads four characters at a time, but it must notice when one of them is the zero at the end. A known trick finds it with two repeated-byte constants. Thumb-2 has room for both in the instructions, where ARM code must first load them into registers:',
    demo('ldr r0, =0x44004142     @ one byte is zero\nsub r1, r0, #0x01010101\nbic r1, r1, r0\nands r1, r1, #0x80808080\nite ne\nmovne r0, #1            @ r0 = 1\nmoveq r0, #0\nsvc #0'),
    'C libraries use this idea for `strlen` and `strcpy`.',
  ],
  'arm-interworking': [
    '**Small and fast in one program.** Most code runs rarely, and is best kept small, in Thumb. A few loops take nearly all the time, and may be faster in ARM state. The rest of the program need not know:',
    armDemo('blx main                @ main is Thumb code\nsvc #0\n\n.thumb\n.thumb_func\nmain:\npush {r4, lr}\nmovs r0, #5\nblx fast                @ to ARM state and back\nsvc #2                  @ print 125\npop {r4, pc}\n\n.arm\n.align 2\nfast:\nmul r1, r0, r0\nmul r0, r1, r0\nbx lr'),
  ],
  'arm-division': [
    '**What compilers do.** Write `x / 3` in C, and you will not find a division in the result, even on processors that have one. Multiplying is faster. For 3 the magic number is `0xaaaaaaab`, and the shift is 33 places in all:',
    armDemo('mov r0, #100\nldr r1, =0xaaaaaaab\numull r2, r3, r0, r1\nmov r0, r3, lsr #1      @ r0 = 33\nsvc #0'),
    'When you read compiled code, a strange constant followed by `umull` is nearly always a division.',
  ],
  'neon-start': [
    '**A negative of a picture.** Each pixel becomes 255 minus itself. With 16 pixels in each step, a picture from a phone with 12 million of them takes 750,000 rounds instead of 12 million:',
    armDemo('ldr r0, =pixels\nvld1.8 {d0}, [r0]\nvmov.i8 d1, #255\nvsub.i8 d0, d1, d0      @ d0 = 255 245 155 55 0 1 2 3\nvst1.8 {d0}, [r0]\nsvc #0\n\n.data\npixels: .byte 0, 10, 100, 200, 255, 254, 253, 252'),
    'For clarity this uses a `d` register, with 8 pixels.',
  ],
  'neon-widths': [
    '**Old sound recordings** use 8 bits, where 128 means silence. Modern code wants 16 signed bits, where 0 does. `vsubl` widens and removes the 128 in one step, and a shift brings the numbers to full size:',
    armDemo('ldr r0, =sound\nvld1.8 {d0}, [r0]\nvmov.i8 d1, #128\nvsubl.u8 q1, d0, d1     @ q1 = 0 72 -128 127 0 0 1 -1\nvshl.i16 q1, q1, #8     @ q1 = 0 18432 -32768 32512 0 0 256 -256\nsvc #0\n\n.data\nsound: .byte 128, 200, 0, 255, 128, 128, 129, 127'),
  ],
  'neon-arithmetic': [
    '**Clearer photos in the dark.** Phones take several pictures and average them, because the noise differs in each while the scene does not. `vrhadd` averages 16 pixels of two pictures at once:',
    armDemo('ldr r0, =pictures\nvld1.8 {d0, d1}, [r0]\nvrhadd.u8 d2, d0, d1    @ d2 = 100 51 200 11 0 255 128 5\nsvc #0\n\n.data\npictures: .byte 98, 50, 210, 12, 0, 255, 127, 4\n.byte 102, 52, 190, 10, 0, 255, 128, 6'),
    { table: [['Instruction', 'Typical use'], ['`vqadd`, `vqsub`', 'mixing sound, brightness'], ['`vmax`, `vmin`', 'limits; growing or thinning shapes in a picture'], ['`vabd`, `vabal`', 'detecting motion, compressing video'], ['`vpmax`', 'the loudest sample of a block']] },
  ],
  'neon-multiply': [
    '**Laying a transparent picture over another.** With a weight w of 64 out of 256, the result is (a × 64 + b × 192) ÷ 256. This runs for every window with a shadow and every subtitle:',
    armDemo('vmov.i8 d0, #200        @ in front\nvmov.i8 d1, #100        @ behind\nvmov.i8 d2, #64         @ weights: 64 + 192 = 256\nvmov.i8 d3, #192\nvmull.u8 q2, d0, d2\nvmlal.u8 q2, d1, d3\nvshrn.i16 d0, q2, #8    @ d0 = 125 125 125 125 125 125 125 125\nsvc #0'),
  ],
  'neon-compare': [
    '**Scanning a document.** A photo of a page is grey. To make the text readable, every pixel from 128 becomes white, and every darker one black. The mask of the comparison **is** the result, since 255 is white:',
    armDemo('ldr r0, =page\nvld1.8 {d0}, [r0]\nvmov.i8 d1, #128\nvcge.u8 d0, d0, d1      @ d0 = 255 0 255 0 0 255 255 0\nsvc #0\n\n.data\npage: .byte 240, 30, 200, 127, 0, 128, 255, 90'),
    '**Searching text.** Fast versions of `strlen` compare 16 bytes with 0 at once, and look closer only if the mask shows a hit.',
  ],
  'neon-shifts': [
    '**Colours from a small screen.** The exercise below packs three colours into 16 bits. Here is the way back for red. Its 5 bits must be stretched to 8, so that the largest value becomes 255 and not 248. `vsri` copies the top bits into the gap at the bottom:',
    armDemo('movw r0, #0xfc10        @ a packed pixel\nvdup.16 q0, r0\nvshrn.i16 d2, q0, #8    @ red at the top of each byte\nvsri.8 d2, d2, #5       @ d2 = 255 255 255 255 255 255 255 255\nsvc #0'),
  ],
  'neon-rearrange': [
    '**Reading picture and network files.** They store words with the highest byte first. `vrev32.8` repairs four words at once, where [[rev]] does one:',
    armDemo('ldr r0, =sizes\nvld1.8 {q0}, [r0]\nvrev32.8 q0, q0         @ q0 = 640 480 8 1\nsvc #0\n\n.data\nsizes: .byte 0, 0, 2, 128, 0, 0, 1, 224, 0, 0, 0, 8, 0, 0, 0, 1'),
    { table: [['Instruction', 'Typical use'], ['`vext`', 'filters, where each result needs its neighbours'], ['`vtrn`', 'turning a picture by 90 degrees'], ['`vzip`', 'joining a left and a right channel'], ['`vtbl`', 'changing the order of colours, text encodings, encryption']] },
  ],
  'neon-structures': [
    '**Stereo to mono.** A small speaker plays only one channel. [[vld2]] separates left and right while loading, and `vhadd` averages them:',
    armDemo('ldr r0, =stereo\nvld2.16 {d0, d1}, [r0]\nvhadd.s16 d0, d0, d1    @ d0 = 150 -150 0 1000\nsvc #0\n\n.data\nstereo: .hword 100, 200, -200, -100, 5, -5, 1000, 1000'),
    'Without `vld2`, you would first have to sort the samples with `vuzp`.',
  ],
}
