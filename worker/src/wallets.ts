import { Address, Cell, contractAddress, loadStateInit } from '@ton/core';

const V1_V2 = new Set([
  'a0cfc2c48aee16a271f2cfc0b7382d81756cecb1017d077faaab3bb602f6868c',
  'd4902fcc9fad74698fa8e353220a68da0dcf72e32bcb2eb9ee04217c17d3062c',
  '587cc789eff1c84f46ec3797e45fc809a14ff5ae24f1e0c7a6a99cc9dc9061ff',
  '5c9a5e68c108e18721a07c42f9956bfb39ad77ec6d624b60c576ec88eee65329',
  'fe9530d3243853083ef2ef0b4c2908c0abf6fa1c31ea243aacaa5bf8c7d753f1'
]);
const V3 = new Set([
  'b61041a58a7980b946e8fb9e198e3c904d24799ffa36574ea4251c41a566f581',
  '84dafa449f98a6987789ba232358072bc0f76dc4524002a5d0918b9a75d2d599'
]);
const V4 = 'feb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0';
const V5 = '20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f';

export function addressFromStateInit(wanted: Address, stateInitB64: string): { address: Address; publicKey: Uint8Array } {
  const cell = Cell.fromBase64(stateInitB64);
  const stateInit = loadStateInit(cell.beginParse());
  if (!stateInit.code || !stateInit.data) {
    throw new Error('wallet state init is incomplete');
  }
  const derived = contractAddress(wanted.workChain, stateInit);
  if (!derived.equals(wanted)) {
    throw new Error('wallet state init does not match the address');
  }
  return { address: derived, publicKey: parsePublicKey(stateInit.code.hash().toString('hex'), stateInit.data) };
}

function parsePublicKey(codeHash: string, dataCell: Cell): Uint8Array {
  const data = dataCell.beginParse();
  if (V1_V2.has(codeHash)) {
    data.skip(32);
    return new Uint8Array(data.loadBuffer(32));
  }
  if (V3.has(codeHash) || codeHash === V4) {
    data.skip(64);
    return new Uint8Array(data.loadBuffer(32));
  }
  if (codeHash === V5) {
    data.skip(1 + 32 + 32);
    return new Uint8Array(data.loadBuffer(32));
  }
  throw new Error('unsupported wallet version');
}
