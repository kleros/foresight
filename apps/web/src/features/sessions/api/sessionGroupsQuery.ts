import { graphql } from "@/lib/graphql/generated";

/** Every group with a member matching `where`, each with its members in the order they claim. */
export const SESSION_GROUPS = graphql(`
  query SessionGroups($where: Session_bool_exp!) {
    SessionGroup(where: { sessions: $where }, order_by: { id: asc }) {
      id
      title
      sessions(order_by: [{ groupIndex: asc }, { id: asc }]) {
        id
        parentMarket
        deployer
        marketName
        title
        description
        icon
        heroImage
        itemNamePlural
        outcomeCount
        keyword
        openingTime
      }
    }
  }
`);
