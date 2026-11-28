import { GroupPage } from "./_components/GroupPage";

/** Next 14 hands a dynamic segment to the page re-encoded with `encodeURIComponent`, so it is decoded here once. */
type Props = { params: { groupId: string } };

export default function Page({ params }: Props) {
  return <GroupPage groupId={decodeURIComponent(params.groupId)} />;
}
