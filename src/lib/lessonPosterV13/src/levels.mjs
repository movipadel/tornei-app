import catalog from './movi-levels.snapshot.json' with {type:'json'};
export {catalog};
// Rendering adapter only. Future app integration supplies its existing IDs or
// numeric MOVI values; this snapshot is not a separately editable classification.
export function resolveLevel(value){
  if(value===undefined||value===null){
    return undefined;
  }
  if(typeof value==='number'&&Number.isFinite(value)&&Object.hasOwn(catalog.numeric,value.toFixed(1))&&Number(value.toFixed(1))===value)
    return catalog.numeric[value.toFixed(1)].toUpperCase();
  if(typeof value==='string'){
    const key=value.trim().toLowerCase();
    if(Object.hasOwn(catalog.descriptive,key))return catalog.descriptive[key].toUpperCase();
  }
  throw new Error('Livello non valido: usare un identificativo o un valore numerico della classificazione MOVI esistente.');
}
