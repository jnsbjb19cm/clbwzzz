// Each packet describes its entire roster. Joining, reconnecting and skipping
// an older packet never requires replaying a delta from another player.
export function encodeUnitColumns(units) {
  const count = units.length;
  const fields = new Map();
  for (let i = 0; i < count; i++) {
    const unit = units[i];
    for (const key in unit) {
      const value = unit[key];
      if (value === undefined) continue; // Same omission as JSON.stringify(unit).
      let values = fields.get(key);
      if (!values) {
        values = new Array(count);
        fields.set(key, values);
      }
      values[i] = value;
    }
  }
  const common = {}, columns = {}, sparse = {};
  for (const [key, values] of fields) {
    const first = values[0];
    if (values.includes(undefined)) {
      const entries = [];
      values.forEach((value, i) => entries.push(i, value));
      sparse[key] = entries;
    } else if ((first === null || typeof first !== 'object') && values.every(value => value === first)) {
      common[key] = first;
    } else {
      columns[key] = values;
    }
  }
  return {count, common, columns, sparse};
}

export function decodeUnitColumns({count, common, columns, sparse}) {
  const units = Array.from({length: count}, () => Object.assign({}, common));
  for (const [key, values] of Object.entries(columns)) {
    for (let i = 0; i < count; i++) units[i][key] = values[i];
  }
  for (const [key, entries] of Object.entries(sparse)) {
    for (let i = 0; i < entries.length; i += 2) units[entries[i]][key] = entries[i + 1];
  }
  return units;
}
