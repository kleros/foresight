import { groupIdOf } from "./_components/groupIdOf";
import { GroupPage } from "./_components/GroupPage";

export default function Page({ params }: { params: { groupId: string } }) {
  return <GroupPage groupId={groupIdOf(params.groupId)} />;
}
