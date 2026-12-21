import { describe, expect, it } from 'vitest';

import { parseDiplomas } from '../utils.js';

const row = (label: string, value: string) =>
  `<tr><td>${label}</td><td><strong>${value}</strong></td></tr>`;

const page = `<div class="panel panel-default">
<div class="panel-heading">Платформа за &quot;учење&quot; &amp; вежби&#160;</div>
<table>
${row('Студент', '221045 - Нела&nbsp;Николова')}
${row('Ментор', 'Иван Китановски')}
${row('Краток опис', 'Апликација за O&#39;Reilly &#x41;PI &#232; &bogus; &#0; &#xD800; &lt;b&#62;')}
</table>
</div>`;

describe('parseDiplomas', () => {
  it('decodes the entities the pages escape text with', () => {
    const [diploma] = parseDiplomas(page);

    expect(diploma?.title).toBe('Платформа за "учење" & вежби');
    expect(diploma?.student).toBe('221045 - Нела Николова');
    expect(diploma?.description).toBe(
      "Апликација за O'Reilly API è &bogus; &#0; &#xD800; &lt;b&#62;",
    );
  });
});
