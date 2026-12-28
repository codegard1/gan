import { expect, it } from 'vitest';
import { openDatabase } from '../src/db/client.js';
import { addCorpusEntry } from '../src/core/corpus.js';

it('flags ambiguous and conflicting corpus transcriptions', () => {
  const db = openDatabase(':memory:');
  try {
    db.exec("INSERT INTO ortho_rules (phonemic_seq, script_seq) VALUES ('a', 'x'), ('b', 'x')");
    const id = addCorpusEntry({ english: 'example', phonemic: 'c', rawScript: 'x' }, db);
    expect(db.prepare('SELECT needs_review, review_reason FROM corpus WHERE id = ?').get(id)).toMatchObject({
      needs_review: 1,
      review_reason: 'Ambiguous orthography; Script and phonemic transcription conflict'
    });
  } finally {
    db.close();
  }
});
