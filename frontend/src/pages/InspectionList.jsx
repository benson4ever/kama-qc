import EntryList from '../components/EntryList';
import { InspectionEntries } from '../components/Entries';

const TABS = [['All', () => true], ['Failed', (i) => i.result === 'fail'], ['Inline', (i) => i.type === 'inline'], ['Final', (i) => i.type === 'final']];
const text = (i) => [i.type];

export default function InspectionList() {
  return <EntryList title="Inspections" path="/inspections" newLabel="New inspection" tabs={TABS} text={text} Entries={InspectionEntries} />;
}
