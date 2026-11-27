import { GroupPage } from "./_components/GroupPage";

type Props = { params: { groupId: string } };

/** A group key is free UTF-8, so the segment arrives percent-encoded. */
function decoded(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export default function Page({ params }: Props) {
  return <GroupPage groupId={decoded(params.groupId)} />;
}
