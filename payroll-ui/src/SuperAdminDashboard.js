import React, { useState } from "react";
import Layout from "./components/Layout";
import DashboardStats from "./pages/DashboardStats";
import CompanyForm from "./pages/CompanyForm";
import CompanyList from "./pages/CompanyList";
import EmployeeForm from "./pages/EmployeeForm";
import EmployeeList from "./pages/EmployeeList";
import { CompanyEditModal } from "./components/CompanyEditModal";

function SuperAdminDashboard({
  setToken,
  onOpenCompanyDashboard,
  onSelectCompany,
  onCompanyUpdated,
}) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [editingCompany, setEditingCompany] = useState(null);

  const handleOpenDashboard = (company) => {
    if (typeof onOpenCompanyDashboard === "function") {
      onOpenCompanyDashboard(company);
    } else if (typeof onSelectCompany === "function") {
      onSelectCompany(company);
    }
  };

  const handleCompanySaved = (updated) => {
    if (typeof onCompanyUpdated === "function") {
      onCompanyUpdated(updated);
    }
    setRefreshKey((k) => k + 1);
  };

  return (
    <Layout setToken={setToken}>
      <DashboardStats />

      <CompanyForm onCompanyCreated={() => setRefreshKey((k) => k + 1)} />

      <CompanyList
        key={refreshKey}
        onEditCompany={(company) => setEditingCompany(company)}
        onOpenCompanyDashboard={handleOpenDashboard}
      />

      <EmployeeForm />
      <EmployeeList />

      <CompanyEditModal
        company={editingCompany}
        onClose={() => setEditingCompany(null)}
        onSaved={handleCompanySaved}
        onOpenDashboard={(updated) => {
          setEditingCompany(null);
          handleOpenDashboard(updated);
        }}
      />
    </Layout>
  );
}

export default SuperAdminDashboard;