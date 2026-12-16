import EntryList from '../components/EntryList';
import { SampleEntries } from '../components/Entries';

const TABS = [['All', () => true], ['Approved', (s) => s.result === 'approved'], ['Not approved', (s) => s.result === 'not_approved']];
const text = (s) => [s.style_id, s.fit];

export default function PPSampleList() {
  return <EntryList title="PP samples" path="/pp-samples" newLabel="New PP sample" tabs={TABS} text={text} Entries={SampleEntries} />;
}
