/**
 * A catalogue of the things English does that another language need not do:
 * the checklist the translator works from. Each entry has an example sentence;
 * its status is worked out by translating that sentence with the current rules.
 */
import type { ConlangStore } from '../core/store.js';
import { translateSentence } from './translator.js';

export type PhenomenonGroup =
  | 'Verbs: time and aspect'
  | 'Verbs: helper words'
  | 'Sentence types'
  | 'Nouns and noun phrases'
  | 'Pronouns'
  | 'Modifiers'
  | 'Clauses and connectives';

export type Phenomenon = {
  id: string;
  group: PhenomenonGroup;
  name: string;
  example: string;
  /** What English is doing, and the question it raises for the other language. */
  explain: string;
  /**
   * How the translator treats it:
   *   feature    = read off as a grammatical feature, expressed by a Word forms rule
   *   setting    = handled by a Sentence grammar setting
   *   lexical    = no special treatment needed; the words are looked up
   *   unanalysed = not recognised yet; the words are translated one by one
   */
  handling: 'feature' | 'setting' | 'lexical' | 'unanalysed';
  /** For 'feature': the features this example should yield, as "category=value". */
  features?: string[];
  /** For 'setting': where the choice is made. */
  setting?: string;
};

export const ENGLISH_PHENOMENA: Phenomenon[] = [
  // Verbs: time and aspect
  { id: 'past_regular', group: 'Verbs: time and aspect', name: 'Past tense with -ed', example: 'I walked with the dog', explain: 'English adds -ed to the verb. How is past time shown?', handling: 'feature', features: ['tense=past'] },
  { id: 'past_irregular', group: 'Verbs: time and aspect', name: 'Irregular past (gave, saw, went)', example: 'I saw the moon', explain: 'About 200 English verbs change their vowel or whole form instead of taking -ed. They are reduced to the dictionary form plus “past”.', handling: 'feature', features: ['tense=past'] },
  { id: 'future_will', group: 'Verbs: time and aspect', name: 'Future with “will”', example: 'I will see the moon', explain: 'English has no future ending; it uses the helper word “will”.', handling: 'feature', features: ['tense=future'] },
  { id: 'future_going_to', group: 'Verbs: time and aspect', name: 'Future with “going to”', example: 'I am going to see the moon', explain: 'A second future built from “go”.', handling: 'unanalysed' },
  { id: 'progressive', group: 'Verbs: time and aspect', name: 'Ongoing action: be + -ing', example: 'I am walking with the dog', explain: 'English splits “I walk” (habit) from “I am walking” (right now). Many languages do not.', handling: 'feature', features: ['aspect=progressive'] },
  { id: 'perfect', group: 'Verbs: time and aspect', name: 'Perfect: have + participle', example: 'They have seen the moon', explain: '“Have seen” links a past event to the present.', handling: 'feature', features: ['aspect=perfect'] },
  { id: 'past_progressive', group: 'Verbs: time and aspect', name: 'Combined: was walking, had seen', example: 'She was walking with the dog', explain: 'Tense and aspect stack in English. Each is read off separately.', handling: 'feature', features: ['tense=past', 'aspect=progressive'] },
  { id: 'third_s', group: 'Verbs: time and aspect', name: 'He walks: the -s ending', example: 'He walks with the dog', explain: 'The only person ending left in English. It is removed; agreement is added back only if you have agreement rules.', handling: 'feature', features: [] },
  { id: 'used_to', group: 'Verbs: time and aspect', name: 'Past habit: “used to”', example: 'I used to walk with the dog', explain: 'A fixed phrase for past habit.', handling: 'unanalysed' },

  // Verbs: helper words
  { id: 'do_support', group: 'Verbs: helper words', name: 'Dummy “do”', example: 'Do you want the ball?', explain: 'English inserts a meaningless “do” to form questions and negatives. It is deleted.', handling: 'setting', setting: 'Removed automatically' },
  { id: 'negation', group: 'Verbs: helper words', name: 'Negation with “not” / “n’t”', example: 'I do not see the dog', explain: 'English needs a helper verb to carry “not”. Until a negation rule exists, “not” is kept as an ordinary word so that it is never lost.', handling: 'feature', features: ['polarity=negative'], setting: 'Kept as your word for “not”. Add a Negation rule under Word forms to place or attach it differently.' },
  { id: 'neg_copula', group: 'Verbs: helper words', name: 'Negating “is”', example: 'The ball is not red', explain: 'With “is” there is no “do”. If your language has no word for “is”, the negative still has to appear somewhere.', handling: 'feature', features: ['polarity=negative'], setting: 'Kept as your word for “not”. Add a Negation rule under Word forms to place or attach it differently.' },
  { id: 'passive', group: 'Verbs: helper words', name: 'Passive: be + participle', example: 'The dog was seen', explain: 'The thing acted on becomes the subject.', handling: 'feature', features: ['voice=passive'] },
  { id: 'passive_by', group: 'Verbs: helper words', name: 'Passive with “by …”', example: 'The ball was given by the man', explain: 'The doer returns in a “by” phrase. Some languages would turn this back into an active sentence.', handling: 'unanalysed' },
  { id: 'infinitive', group: 'Verbs: helper words', name: '“to” + verb', example: 'I want to see the sun', explain: 'English marks a dependent verb with “to”.', handling: 'feature', features: ['form=infinitive'] },
  { id: 'modal_can', group: 'Verbs: helper words', name: 'Modal verbs (can, must, should)', example: 'I can see the moon', explain: 'Helper verbs for ability, duty and possibility. They take no endings and no “to”. Translated as ordinary words for now.', handling: 'unanalysed' },
  { id: 'gerund', group: 'Verbs: helper words', name: '-ing as a noun', example: 'I like walking', explain: 'The same -ing form names the activity. It is often misread as an ongoing action.', handling: 'unanalysed' },
  { id: 'phrasal', group: 'Verbs: helper words', name: 'Phrasal verbs (give up, look for)', example: 'I look for the dog', explain: 'Verb plus small word with a meaning of its own. Needs a lexicon entry for the whole phrase.', handling: 'unanalysed' },

  // Sentence types
  { id: 'order', group: 'Sentence types', name: 'Subject, verb, object order', example: 'The man sees the dog', explain: 'English relies on order to show who does what.', handling: 'setting', setting: 'Sentence grammar: sentence order' },
  { id: 'copula', group: 'Sentence types', name: '“is / are” linking sentences', example: 'The ball is red', explain: 'English requires a verb even when nothing happens.', handling: 'setting', setting: 'Sentence grammar: mood words' },
  { id: 'yes_no', group: 'Sentence types', name: 'Yes / no questions', example: 'Is the ball red?', explain: 'English swaps subject and helper verb.', handling: 'setting', setting: 'Sentence grammar: mood words' },
  { id: 'wh', group: 'Sentence types', name: 'What / who / where questions', example: 'What do you want?', explain: 'The question word moves to the front and “do” appears.', handling: 'setting', setting: 'Sentence grammar: question words' },
  { id: 'wh_subject', group: 'Sentence types', name: 'Questioning the subject', example: 'Who sees the dog?', explain: 'No “do” and no reordering when the question word is the subject.', handling: 'setting', setting: 'Sentence grammar: question words' },
  { id: 'imperative', group: 'Sentence types', name: 'Commands', example: 'Give me the ball', explain: 'English simply drops the subject.', handling: 'feature', features: ['mood=imperative'] },
  { id: 'neg_imperative', group: 'Sentence types', name: 'Negative commands', example: "Don't give me the ball", explain: '“Do” appears again, only to carry “not”.', handling: 'feature', features: ['mood=imperative', 'polarity=negative'] },
  { id: 'wish', group: 'Sentence types', name: 'Wishes: “May …”', example: 'May you see the sun', explain: 'A leftover subjunctive.', handling: 'setting', setting: 'Sentence grammar: mood words' },
  { id: 'existential', group: 'Sentence types', name: '“There is …”', example: 'There is a dog in the house', explain: 'A dummy “there” introduces something new.', handling: 'unanalysed' },
  { id: 'dummy_it', group: 'Sentence types', name: 'Dummy “it”', example: 'It is cold', explain: 'English needs a subject even when there is none.', handling: 'unanalysed' },
  { id: 'two_objects', group: 'Sentence types', name: 'Two objects: give X Y', example: 'The man gave the dog a ball', explain: 'The recipient comes first with no marking at all.', handling: 'setting', setting: 'Sentence grammar: sentence order (recipient)' },

  // Nouns and noun phrases
  { id: 'plural', group: 'Nouns and noun phrases', name: 'Plural -s', example: 'I see the dogs', explain: 'English marks more-than-one on nearly every noun.', handling: 'feature', features: ['number=plural'] },
  { id: 'plural_irregular', group: 'Nouns and noun phrases', name: 'Irregular plurals (men, children)', example: 'I see the men', explain: 'Reduced to the singular plus “plural”.', handling: 'feature', features: ['number=plural'] },
  { id: 'the', group: 'Nouns and noun phrases', name: '“the”', example: 'I see the moon', explain: 'Marks something already known.', handling: 'setting', setting: 'Sentence grammar: article words' },
  { id: 'a', group: 'Nouns and noun phrases', name: '“a / an”', example: 'I have a dog', explain: 'Marks something new. “An” before vowels is a pure sound rule.', handling: 'setting', setting: 'Sentence grammar: article words' },
  { id: 'possessive_s', group: 'Nouns and noun phrases', name: 'Possession with ’s', example: "I see the man's dog", explain: 'Owner first, then ’s.', handling: 'setting', setting: 'Sentence grammar: noun phrase order, linking word' },
  { id: 'possessive_of', group: 'Nouns and noun phrases', name: 'Possession with “of”', example: 'I see the dog of the man', explain: 'Owner second, after “of”. English has both patterns.', handling: 'unanalysed' },
  { id: 'demonstrative', group: 'Nouns and noun phrases', name: 'this / that / these / those', example: 'I want this ball', explain: 'Pointing words, which also show number in English.', handling: 'setting', setting: 'Sentence grammar: noun phrase order' },
  { id: 'numeral', group: 'Nouns and noun phrases', name: 'Numbers with nouns', example: 'I see two dogs', explain: 'English still marks the plural after a number. Many languages do not.', handling: 'feature', features: ['number=plural'] },
  { id: 'preposition', group: 'Nouns and noun phrases', name: 'Prepositions', example: 'I walk with the dog', explain: 'Small words before the noun phrase show its role.', handling: 'setting', setting: 'Sentence grammar: adpositions' },

  // Pronouns
  { id: 'pronoun_case', group: 'Pronouns', name: 'I / me, he / him', example: 'He sees me', explain: 'Pronouns are the one place English still marks subject against object.', handling: 'setting', setting: 'Sentence grammar: pronouns' },
  { id: 'pronoun_poss', group: 'Pronouns', name: 'my / your / their', example: 'This is my friend', explain: 'Possessor forms of the pronouns.', handling: 'setting', setting: 'Sentence grammar: pronouns, noun phrase order' },
  { id: 'pronoun_you', group: 'Pronouns', name: '“you” for one or many', example: 'You help the friend', explain: 'English cannot tell one “you” from several. The translator assumes one.', handling: 'unanalysed' },
  { id: 'reflexive', group: 'Pronouns', name: 'myself / themselves', example: 'I see myself', explain: 'A special form when subject and object are the same.', handling: 'unanalysed' },

  // Modifiers
  { id: 'adjective', group: 'Modifiers', name: 'Adjective before noun', example: 'I want the red ball', explain: 'English puts the adjective first and never changes it.', handling: 'setting', setting: 'Sentence grammar: noun phrase order' },
  { id: 'comparative', group: 'Modifiers', name: '-er and “more”', example: 'I see the redder moon', explain: 'Two ways to say the same thing, chosen by word length.', handling: 'setting', setting: 'Sentence grammar: comparison' },
  { id: 'superlative', group: 'Modifiers', name: '-est and “most”', example: 'You help the most special friend', explain: 'Likewise.', handling: 'setting', setting: 'Sentence grammar: comparison' },
  { id: 'than', group: 'Modifiers', name: 'Comparing with “than”', example: 'The dog is bigger than the cat', explain: 'The thing compared against is introduced by “than”.', handling: 'unanalysed' },
  { id: 'adverb', group: 'Modifiers', name: 'Adverbs', example: 'I quickly see the moon', explain: 'English adverbs float; yours may have one fixed place.', handling: 'setting', setting: 'Sentence grammar: adverbs' },

  // Clauses and connectives
  { id: 'and', group: 'Clauses and connectives', name: 'Joining sentences: and, but', example: 'I see the dog and you see the moon', explain: 'Each half is reordered on its own.', handling: 'setting', setting: 'Handled clause by clause' },
  { id: 'and_np', group: 'Clauses and connectives', name: 'Joining nouns: X and Y', example: 'I see the dog and the cat', explain: 'Two noun phrases sharing one role.', handling: 'unanalysed' },
  { id: 'that_clause', group: 'Clauses and connectives', name: '“that” clauses', example: 'I think that you know', explain: 'A whole sentence as the object of a verb.', handling: 'setting', setting: 'Handled clause by clause' },
  { id: 'relative', group: 'Clauses and connectives', name: 'Relative clauses', example: 'I see the man who helps you', explain: 'A sentence describing a noun, with a gap where that noun would be.', handling: 'unanalysed' },
  { id: 'conditional', group: 'Clauses and connectives', name: 'If … then', example: 'If you see the dog, I walk', explain: 'English back-shifts tenses in conditions (“if I were”).', handling: 'unanalysed' }
];

export type PhenomenonStatus = 'mapped' | 'needs_rule' | 'unanalysed';

export type PhenomenonResult = {
  phenomenon: Phenomenon;
  status: PhenomenonStatus;
  phonemic: string;
  gloss: string;
  /** Features this example yields that no rule expresses yet. */
  missing: string[];
  error: string | null;
};

export function assessPhenomena(store: ConlangStore, catalogue: Phenomenon[] = ENGLISH_PHENOMENA): PhenomenonResult[] {
  return catalogue.map(phenomenon => {
    try {
      const result = translateSentence(phenomenon.example, { mood: 'auto' }, store);
      const expected = phenomenon.features ?? [];
      const missing = result.unmarkedFeatures.filter(entry => expected.some(f => entry.startsWith(f)));
      const status: PhenomenonStatus = phenomenon.handling === 'unanalysed'
        ? 'unanalysed'
        : missing.length > 0 ? 'needs_rule' : 'mapped';
      return { phenomenon, status, phonemic: result.phonemic, gloss: result.interlinearGloss, missing, error: null };
    } catch (error) {
      return { phenomenon, status: 'unanalysed', phonemic: '', gloss: '', missing: [], error: (error as Error).message };
    }
  });
}
