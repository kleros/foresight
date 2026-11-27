import { GroupPage } from "./_components/GroupPage";

/** Next decodes a dynamic segment once, so `groupId` is the indexer's id as `paths.group.getHref` encoded it. */
type Props = { params: { groupId: string } };

export default function Page({ params }: Props) {
  return <GroupPage groupId={params.groupId} />;
}
