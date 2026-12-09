/**
 * Reads tables from Excel (.xlsx/.xls via SheetJS), CSV or JSON and maps
 * German or English column names.
 */
(function (LCO) {
  'use strict';

  const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

  const COLS = {
    t: ['thickness', 'thick', 'dicke', 'starke', 'staerke', 't', 'thicknessmm', 'dickemm'],
    w: ['width', 'breite', 'w', 'widthmm', 'breitemm'],
    dims: ['dimension', 'dimensions', 'size', 'mass', 'masse', 'querschnitt', 'format', 'product', 'produkt'],
    qty: ['qty', 'quantity', 'menge', 'anzahl', 'stk', 'stuck', 'stueck', 'pieces', 'maxqty'],
    price: ['price', 'preis', 'eurm3', 'priceeurm3', 'preiseurm3', 'pricem3', 'preism3', 'eur', 'euro', 'pricepm3'],
    zone: ['zone', 'bereich', 'position', 'lage'],
    len: ['length', 'len', 'lange', 'laenge', 'lengthmm', 'langemm', 'l'],
    tree: ['tree', 'baum', 'stamm', 'log', 'treeid', 'baumnr'],
    order: ['order', 'auftrag', 'orderid', 'auftragsnr', 'id', 'kunde', 'customer'],
  };

  class TableImport {
    static async readFile(file) {
      const name = file.name.toLowerCase();
      if (name.endsWith('.json')) {
        const j = JSON.parse(await file.text());
        return Array.isArray(j) ? j : (j.products || j.rows || []);
      }
      if (name.endsWith('.csv') || name.endsWith('.txt')) return TableImport.parseCSV(await file.text());
      if (!window.XLSX) throw new Error('The Excel reader could not load (it needs internet). Save the sheet as CSV and import that instead.');
      const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
      return window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    }

    static parseCSV(text) {
      const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim());
      if (!lines.length) return [];
      const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ',';
      const split = l => l.split(sep).map(c => c.trim().replace(/^"|"$/g, ''));
      const head = split(lines[0]);
      return lines.slice(1).map(l => {
        const c = split(l), o = {};
        head.forEach((h, i) => { o[h] = c[i] == null ? '' : c[i]; });
        return o;
      });
    }

    static pick(row, names) {
      for (const k of Object.keys(row)) if (names.includes(norm(k))) return row[k];
      return '';
    }

    static num(v) {
      if (typeof v === 'number') return v;
      const n = parseFloat(String(v).replace(/[^0-9,.\-]/g, '').replace(',', '.'));
      return isNaN(n) ? 0 : n;
    }

    /** [t, w] from separate columns or a "45x100" style column. */
    static dims(row) {
      let t = TableImport.num(TableImport.pick(row, COLS.t)), w = TableImport.num(TableImport.pick(row, COLS.w));
      if (!(t > 0 && w > 0)) {
        const m = String(TableImport.pick(row, COLS.dims)).match(/(\d+(?:[.,]\d+)?)\s*[x×*\/]\s*(\d+(?:[.,]\d+)?)/i);
        if (m) { t = TableImport.num(m[1]); w = TableImport.num(m[2]); }
      }
      return t > 0 && w > 0 ? [Math.min(t, w), Math.max(t, w)] : null;
    }
  }

  TableImport.COLS = COLS;
  LCO.TableImport = TableImport;
})(window.LCO = window.LCO || {});
