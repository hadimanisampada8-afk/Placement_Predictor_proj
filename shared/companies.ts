import type { CompanyCriteria } from "./types";

const graduationYears = Array.from({ length: 7 }, (_value, index) => new Date().getFullYear() + index);

export const companies: CompanyCriteria[] = [
  {
    id: "infosys",
    name: "Infosys",
    initials: "IN",
    category: "IT services",
    minCgpa: 6,
    maxBacklogs: 0,
    minAttendance: 75,
    minSkills: 2,
    graduationYears,
    note: "Illustrative campus criteria; verify the current role listing."
  },
  {
    id: "tcs",
    name: "Tata Consultancy Services",
    initials: "TCS",
    category: "IT services",
    minCgpa: 6,
    maxBacklogs: 0,
    minAttendance: 75,
    minSkills: 2,
    graduationYears,
    note: "Illustrative campus criteria; role and academic rules can vary."
  },
  {
    id: "accenture",
    name: "Accenture",
    initials: "AC",
    category: "Consulting & technology",
    minCgpa: 6.5,
    maxBacklogs: 0,
    minAttendance: 75,
    minSkills: 3,
    graduationYears,
    note: "Illustrative campus criteria; verify the current role listing."
  },
  {
    id: "deloitte",
    name: "Deloitte",
    initials: "DE",
    category: "Consulting & technology",
    minCgpa: 7,
    maxBacklogs: 0,
    minAttendance: 80,
    minSkills: 3,
    graduationYears,
    note: "Illustrative campus criteria; verify the current role listing."
  },
  {
    id: "zoho",
    name: "Zoho",
    initials: "ZO",
    category: "Product engineering",
    minCgpa: 6,
    maxBacklogs: 1,
    minAttendance: 70,
    minSkills: 3,
    graduationYears,
    note: "Illustrative campus criteria; selection is role-specific."
  },
  {
    id: "microsoft",
    name: "Microsoft",
    initials: "MS",
    category: "Product engineering",
    minCgpa: 7.5,
    maxBacklogs: 0,
    minAttendance: 80,
    minSkills: 4,
    graduationYears,
    note: "Illustrative campus criteria; verify the current role listing."
  }
];
