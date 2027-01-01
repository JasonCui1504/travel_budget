import { CONTRIBUTION_FIELDS } from "@/lib/contribution-fields";
import { makeCrud } from "@/lib/crud";

const { PUT, DELETE } = makeCrud("contribution_changes", [...CONTRIBUTION_FIELDS]);
export { PUT, DELETE };
