import { CONTRIBUTION_FIELDS } from "@/lib/contribution-fields";
import { makeCrud } from "@/lib/crud";

const { POST } = makeCrud("contribution_changes", [...CONTRIBUTION_FIELDS]);
export { POST };
