export const INVENTORY_TABLE = {
  name: "inventory",
  label: "Inventory",
  useForPages: true,
  columns: [
    { name: "vin", label: "VIN", type: "TEXT" },
    { name: "stock_number", label: "Stock #", type: "TEXT" },
    { name: "year", label: "Year", type: "NUMBER" },
    { name: "make", label: "Make", type: "TEXT" },
    { name: "model", label: "Model", type: "TEXT" },
    { name: "condition", label: "Condition", type: "TEXT" },
    { name: "body_type", label: "Body Type", type: "TEXT" },
    { name: "price", label: "Price", type: "NUMBER" },
    { name: "miles", label: "Miles", type: "NUMBER" },
    { name: "fuel_type", label: "Fuel Type", type: "TEXT" },
    { name: "ext_color", label: "Exterior Color", type: "TEXT" },
    { name: "photos", label: "Photos", type: "TEXT" },
    { name: "status", label: "Status", type: "TEXT" },
    { name: "location_id", label: "Location ID", type: "TEXT" },
    { name: "category", label: "Category", type: "TEXT" },
    { name: "specs", label: "Specs (JSON)", type: "TEXT" },
    { name: "slug", label: "Slug", type: "TEXT" },
    { name: "description", label: "Description", type: "RICHTEXT" },
    // "feed" marks a row as owned by the automated sync. Rows left blank are treated as
    // hand-managed and are never overwritten or unpublished — see sync/src/diff.ts.
    { name: "source", label: "Source", type: "TEXT" },
    { name: "trim", label: "Trim", type: "TEXT" },
    { name: "msrp", label: "MSRP", type: "NUMBER" },
    { name: "rebate_price", label: "Rebate Price", type: "NUMBER" },
  ],
} as const;

/**
 * Columns added after the first release. A table provisioned before them is still adoptable
 * and still syncs — writes simply omit whatever the table does not have. Requiring them
 * would lock every earlier install out of re-provisioning for a field they never had.
 */
export const OPTIONAL_COLUMNS = new Set(["source", "trim", "msrp", "rebate_price"]);
