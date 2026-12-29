/** Plain-English wallet sign-in text. Client and server must build the exact same string. */
export function sessionMessage(p: { domain: string; address: string; chainId: number; nonce: string }) {
  return [
    `${p.domain} wants you to sign in to Full Send.`,
    ``,
    `This proves you own this wallet. It is not a transaction and costs no gas.`,
    ``,
    `After you sign in, Full Send can sync your history, scheduled sends, and contacts across your devices.`,
    `Automatic sends and Fast DCA still need a separate approval that lists the exact amounts and limits.`,
    ``,
    `Wallet: ${p.address}`,
    `Network: ${p.chainId}`,
    `Code: ${p.nonce}`,
  ].join("\n");
}
