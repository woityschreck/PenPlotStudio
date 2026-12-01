// Generic pen sets (colours approximate common ink types; widths in mm).
const P = (name, color, width = 0.3) => ({ name, color, width, enabled: true });

export const PEN_SETS = {
  'Black fineliner': [P('Black 0.3', '#141414', 0.3)],
  'Black + grey (tone)': [P('Light grey', '#b4b4b4', 0.3), P('Mid grey', '#6e6e6e', 0.3), P('Black', '#141414', 0.3)],
  'CMYK': [P('Cyan', '#00a3e0'), P('Magenta', '#e0007a'), P('Yellow', '#ffd400'), P('Black', '#141414')],
  'RGB + black': [P('Red', '#d7262e'), P('Green', '#1f8a3b'), P('Blue', '#1f4fb5'), P('Black', '#141414')],
  'Sepia': [P('Sand', '#d9b98c'), P('Sepia', '#8a5a2b'), P('Dark brown', '#3b2414')],
  'Blue ink': [P('Royal blue', '#1d3fa6', 0.4)],
  'Rainbow 6': [P('Red', '#e03a3e'), P('Orange', '#f5821f'), P('Yellow', '#fdb913'), P('Green', '#3aa655'), P('Blue', '#2f6db5'), P('Violet', '#7b4fa0')],
  'Gold on black (inverted)': [P('Gold gel', '#c9a227', 0.5)],
};

export const clonePens = (name) => PEN_SETS[name].map((p) => ({ ...p }));
