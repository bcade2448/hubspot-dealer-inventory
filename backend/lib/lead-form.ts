export type Http = typeof fetch;
const BASE = "https://api.hubapi.com/marketing/v3/forms";

export const LEAD_FORM_NAME = "Vehicle Inquiry";

/** Contact properties the storefront form fills. All are HubSpot defaults — no custom
 *  property creation, which would need a schema scope we deliberately do not request. */
const FIELDS = [
  { name: "firstname", label: "First name", fieldType: "single_line_text", required: true },
  { name: "lastname", label: "Last name", fieldType: "single_line_text", required: true },
  { name: "email", label: "Email", fieldType: "email", required: true },
  { name: "phone", label: "Phone", fieldType: "phone", required: false },
  { name: "message", label: "Message", fieldType: "multi_line_text", required: false },
];

function body() {
  return {
    formType: "hubspot",
    name: LEAD_FORM_NAME,
    fieldGroups: [
      {
        groupType: "default_group",
        richTextType: "text",
        fields: FIELDS.map((f) => ({
          objectTypeId: "0-1",
          name: f.name,
          label: f.label,
          fieldType: f.fieldType,
          required: f.required,
          hidden: false,
          // The live API rejects a field without this: "Some required fields were not set:
          // [validation]". It is required even when nothing is being validated.
          validation: f.fieldType === "email"
            ? { blockedEmailDomains: [], useDefaultBlockList: false }
            : { blockedEmailDomains: [] },
        })),
      },
    ],
    configuration: {
      language: "en",
      cloneable: true,
      postSubmitAction: { type: "thank_you", value: "Thanks — we'll be in touch shortly." },
      editable: true,
      archivable: true,
      recaptchaEnabled: false,
      notifyContactOwner: false,
      notifyRecipients: [],
    },
    displayOptions: {
      renderRawHtml: false,
      theme: "default_style",
      submitButtonText: "Send inquiry",
      style: {},
      cssClass: "",
    },
    legalConsentOptions: { type: "none" },
  };
}

/**
 * Create the dealer's inquiry form, or adopt the one we created previously. Submissions from
 * the public storefront go to HubSpot's forms endpoint, which lands the lead in the dealer's
 * CRM as a contact with a form-submission timeline entry — the thing a dealer actually checks.
 */
export async function ensureLeadForm(token: string, http: Http = fetch): Promise<string> {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const existing = await http(`${BASE}?limit=100`, { headers });
  if (existing.ok) {
    const list: any = await existing.json();
    const found = (list.results ?? []).find((f: any) => f.name === LEAD_FORM_NAME);
    if (found?.id) return String(found.id);
  }

  const res = await http(BASE, { method: "POST", headers, body: JSON.stringify(body()) });
  if (!res.ok) throw new Error(`lead form create failed: ${res.status} ${await res.text()}`);
  const { id } = (await res.json()) as { id: string };
  if (!id) throw new Error("lead form create returned no id");
  return String(id);
}
