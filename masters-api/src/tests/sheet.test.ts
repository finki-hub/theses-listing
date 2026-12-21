import { describe, expect, it } from 'vitest';

import type { MasterThesis } from '../utils.js';

import {
  cleanMentor,
  DEFENDED_STATUS,
  mergeTheses,
  parseCsv,
  parseSheetTheses,
} from '../sheet.js';

const thesis = (student: string, title: string): MasterThesis => ({
  dateOfPresentation: '',
  description: '',
  fileId: null,
  member: '',
  mentor: 'Ментор',
  president: '',
  status: '',
  student,
  title,
});

describe('master theses sheet', () => {
  it('reads quoted fields with commas, quotes and line breaks', () => {
    expect(parseCsv('a,"b, ""c""\nd",e\r\nf,g,h')).toStrictEqual([
      ['a', 'b, "c"\nd', 'e'],
      ['f', 'g', 'h'],
    ]);
  });

  it.each([
    ['академик д-р Љупчо Коцарев, ред.', 'Љупчо Коцарев'],
    ['Вон.проф.д-р Анастас Мишев', 'Анастас Мишев'],
    ['вон.проф..д-р Смилка Јанеска Саркањац', 'Смилка Јанеска Саркањац'],
    ['Вон.проф. д- р Соња Филипоска', 'Соња Филипоска'],
    ['проф. Д-р Марјан Гушев.', 'Марјан Гушев'],
    ['ментор проф. д-р Владимир Трајковиќ.', 'Владимир Трајковиќ'],
    ['оф. д-р Жанета Попеска.', 'Жанета Попеска'],
    ['д-р Владимир Трајковиќ, вонреден професор', 'Владимир Трајковиќ'],
    ['проф др Данило Глигоровски', 'Данило Глигороски'],
    ['Проф. д-р Маргита Кон Поповска', 'Маргита Кон-Поповска'],
    ['проф. д-р. Маргита Кон-Поповска', 'Маргита Кон-Поповска'],
    ['Соња Гиевска/ Андреа Кулаков', 'Соња Гиевска'],
    ['Aна Мадевска Богданова.', 'Ана Мадевска Богданова'],
    ['проф. д-р Димитср Трајанов', 'Димитар Трајанов'],
    ['доц. д-р Драган Михајлов', 'Драган Михајлов'],
  ])('reads the mentor in %s', (value, name) => {
    expect(cleanMentor(value)).toBe(name);
  });

  it('reads the theses and leaves out a row with no mentor', () => {
    const theses = parseSheetTheses(
      [
        'Име и презиме,Тема,Ментор,Датум на одбрана,Време на одбрана,Просторија',
        'Марко Петров,"Наслов, прв",вон. проф. д-р Иван Китановски,11.06.2026,,',
        'Ана Ана,Наслов,#NAME?,01.01.2020,,',
      ].join('\n'),
    );

    expect(theses).toStrictEqual([
      {
        dateOfPresentation: '11.06.2026',
        description: '',
        fileId: null,
        member: '',
        mentor: 'Иван Китановски',
        president: '',
        status: DEFENDED_STATUS,
        student: 'Марко Петров',
        title: 'Наслов, прв',
      },
    ]);
  });

  it('refuses a sheet whose columns changed', () => {
    expect(() => parseSheetTheses('Име,Наслов\nА,Б')).toThrow('columns');
  });

  it('keeps the thesis system’s record of a thesis both hold', () => {
    const system = [thesis('249048 - Петров Марко', 'Нов наслов')];
    const merged = mergeTheses(system, [
      thesis('Марко Петров', 'Стар наслов'),
      thesis('Друг Студент', 'НОВ НАСЛОВ.'),
      { ...thesis('Марко Петров', 'Друг наслов'), mentor: 'Друг Ментор' },
      thesis('Трет Студент', 'Трет наслов'),
    ]);

    // Another Марко Петров, with another mentor, defended a thesis of his own.
    expect(merged.map((item) => item.title)).toStrictEqual([
      'Нов наслов',
      'Друг наслов',
      'Трет наслов',
    ]);
  });

  it('reads a sheet that starts with a byte order mark', () => {
    expect(
      parseSheetTheses(
        '\u{FEFF}Име и презиме,Тема,Ментор,Датум на одбрана\nА Б,Наслов,проф. Ц Д,01.01.2015',
      ),
    ).toHaveLength(1);
  });
});
