// Provisional topics for the static prototype; taxonomy is settled later.
type Topic = { label: string; id: string };
type Category = Topic & { children?: Topic[] };
export const categories: Category[] = [
  { label: 'Příroda', id: 'priroda', children: [{ label: 'Zvířata', id: 'zvirata' }, { label: 'Planeta', id: 'planeta' }] },
  { label: 'Věda', id: 'veda' }, { label: 'Kultura', id: 'kultura' },
  { label: 'Lidé', id: 'lide' }, { label: 'Cestování', id: 'cestovani' },
  { label: 'Nápady', id: 'napady' }, { label: 'Objevy', id: 'objevy' },
  { label: 'Vesmír', id: 'vesmir' }, { label: 'Oceány', id: 'oceany' },
  { label: 'Lesy', id: 'lesy' }, { label: 'Rostliny', id: 'rostliny' },
  { label: 'Zahrady', id: 'zahrady' }, { label: 'Umění', id: 'umeni' },
  { label: 'Hudba', id: 'hudba' }, { label: 'Knihy', id: 'knihy' },
  { label: 'Film', id: 'film' }, { label: 'Historie', id: 'historie' },
  { label: 'Architektura', id: 'architektura' }, { label: 'Města', id: 'mesta' },
  { label: 'Krajina', id: 'krajina' }, { label: 'Řemesla', id: 'remesla' },
  { label: 'Technologie', id: 'technologie' }, { label: 'Vzdělávání', id: 'vzdelavani' },
  { label: 'Komunity', id: 'komunity' }, { label: 'Inspirace', id: 'inspirace' },
];
export const allTopics = categories.flatMap(category => category.children ? [category, ...category.children] : [category]);
