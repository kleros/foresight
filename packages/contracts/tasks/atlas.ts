import type { HardhatRuntimeEnvironment } from "hardhat/types";

const LOGIN_MESSAGE = "foresight simulate-session";

/** Signs in to mock-atlas as the network's first signer. */
export async function atlasLogin(hre: HardhatRuntimeEnvironment, atlasUrl: string): Promise<string> {
  const signer = await hre.ethers.provider.getSigner();
  const login = await fetch(`${atlasUrl}/graphql`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operationName: "Login",
      variables: { message: LOGIN_MESSAGE, signature: await signer.signMessage(LOGIN_MESSAGE) },
    }),
  });
  return ((await login.json()) as { data: { login: { accessToken: string } } }).data.login.accessToken;
}

/** Stores `file` on mock-atlas's IPFS store. @returns its `ipfs://` uri. */
export async function atlasUpload(atlasUrl: string, token: string, file: File): Promise<string> {
  const form = new FormData();
  form.set("file", file);
  const upload = await fetch(`${atlasUrl}/ipfs/file`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  if (!upload.ok) throw new Error(`mock-atlas upload failed: ${upload.status}`);
  return `ipfs://${(await upload.text()).trim()}`;
}

/** Stores `document` as JSON on mock-atlas. @returns its `ipfs://` uri. */
export async function atlasUploadDocument(
  hre: HardhatRuntimeEnvironment,
  atlasUrl: string,
  document: unknown,
): Promise<string> {
  const token = await atlasLogin(hre, atlasUrl);
  return atlasUpload(
    atlasUrl,
    token,
    new File([JSON.stringify(document)], "metadata.json", { type: "application/json" }),
  );
}
