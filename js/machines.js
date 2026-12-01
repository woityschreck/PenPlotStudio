// Machine profiles: G-code settings + speeds + firmware for the plotter panel.
// Paper position (offset) is deliberately NOT part of a profile – it is always set by the user.
// The CR-10S profiles come from the Penplotter project: "Z set by hand" = to_gcode.py (G92 Z0 at the
// pen height set before starting), "Z homing" = banner.py (spring holder, Z homed next to the paper).

export const MACHINE_PROFILES = {
  'CR-10S Penplotter (Marlin, Z set by hand)': {
    firmware: 'marlin',
    note: 'Before starting: lower Z by hand until the pen just touches the paper – that height becomes Z0 (G92). Only X/Y are homed. With one file per pen, set Z by hand before each file. In a single file, each pen change pauses (OctoPrint @pause): swap the pen, lower Z until it touches the paper, resume – that height becomes the new Z0.',
    machine: { drawSpeed: 2400, travelSpeed: 6000, liftTime: 0.3 },
    gcode: {
      originBottomLeft: true,
      penUp: 'G0 Z3 F600', penDown: 'G1 Z0 F600', dwellUp: 0, dwellDown: 0, useG0: true, decimals: 2,
      penChange: 'rezero',
      header: [
        'G21 ; mm', 'G90 ; absolute', 'M107 ; fan off', 'M104 S0', 'M140 S0', 'M220 S100',
        'G92 Z0 ; current pen height = paper (set by hand before starting)',
        'G0 Z10 F600 ; lift 10 mm so homing leaves no marks',
        'G28 X Y ; home X/Y only',
        'G0 Z3 F600 ; travel height',
      ].join('\n'),
      footer: ['G0 Z13 F600', 'G0 X0 Y300 F6000 ; bed to the front', 'M84 ; motors off'].join('\n'),
    },
  },
  'CR-10S Penplotter (Marlin, Z homing)': {
    firmware: 'marlin',
    note: 'Spring holder: Z is homed next to the paper at X10 Y150; pen down = Z1.7, up = Z5.',
    machine: { drawSpeed: 2400, travelSpeed: 6000, liftTime: 0.33 },
    gcode: {
      originBottomLeft: true,
      penUp: 'G0 Z5 F600', penDown: 'G1 Z1.7 F600', dwellUp: 0, dwellDown: 0, useG0: true, decimals: 2, penChange: 'plain',
      header: [
        'G21 ; mm', 'G90 ; absolute', 'M107 ; fan off', 'M104 S0', 'M140 S0', 'M220 S100',
        'G91', 'G1 Z10 F600 ; lift pen safely', 'G90',
        'G28 X Y', 'G0 X10 Y150 F6000', 'G28 Z ; home Z next to the paper (spring holder)', 'G0 Z5 F600',
      ].join('\n'),
      footer: ['G0 Z15 F600', 'G0 X0 Y300 F6000 ; bed to the front', 'M84 ; motors off'].join('\n'),
    },
  },
  'GRBL servo pen (M3 S)': {
    firmware: 'grbl',
    machine: { drawSpeed: 3000, travelSpeed: 6000, liftTime: 0.15 },
    gcode: {
      originBottomLeft: true,
      penUp: 'M3 S30', penDown: 'M3 S90', dwellUp: 0.15, dwellDown: 0.15, useG0: true, decimals: 3, penChange: 'plain',
      header: 'G21 ; mm\nG90 ; absolute\nM3 S30',
      footer: 'M3 S30\nG0 X0 Y0\nM5',
    },
  },
  'GRBL Z-axis pen': {
    firmware: 'grbl',
    machine: { drawSpeed: 3000, travelSpeed: 6000, liftTime: 0.15 },
    gcode: {
      originBottomLeft: true,
      penUp: 'G0 Z5', penDown: 'G1 Z0 F1000', dwellUp: 0, dwellDown: 0, useG0: true, decimals: 3, penChange: 'plain',
      header: 'G21 ; mm\nG90 ; absolute', footer: 'G0 Z5\nG0 X0 Y0',
    },
  },
};

export const DEFAULT_MACHINE = 'CR-10S Penplotter (Marlin, Z set by hand)';
export const PROFILE_REV = 5; // bump to move saved settings once onto a changed default profile
export const RENAMED_PROFILES = { 'CR-10S Penplotter (Marlin, Z pen)': 'CR-10S Penplotter (Marlin, Z homing)' };
