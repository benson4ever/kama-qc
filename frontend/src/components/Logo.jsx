import { brand } from '../lib/brand';

export default function Logo() {
  return <><img className="logo-mark" src="/favicon.svg" alt="" /><span>{brand.name}</span></>;
}
