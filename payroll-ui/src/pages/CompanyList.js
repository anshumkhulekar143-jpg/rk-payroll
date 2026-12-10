import React, { useEffect, useState } from "react";
import axios from "axios";

const API_BASE =
  import.meta.env.VITE_API_URL || "https://rk-payroll.onrender.com";

function CompanyList({ onOpenCompanyDashboard }) {
  const [companies, setCompanies] = useState([]);
  const [companyName, setCompanyName] = useState("");
  const [companyCode, setCompanyCode] = useState("");
  const [message, setMessage] = useState("");

  // Edit state for fixing PF / Company Code or Name
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editCode, setEditCode] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const loadCompanies = async () => {
    try {
      const res = await axios.get(`${API_BASE}/api/companies`);
      const list = Array.isArray(res.data)
        ? res.data
        : res.data.companies || [];
      setCompanies(list);
    } catch (error) {
      setMessage("Failed to load companies");
    }
  };

  useEffect(() => {
    loadCompanies();
  }, []);

  const addCompany = async (e) => {
    e.preventDefault();

    try {
      const res = await axios.post(`${API_BASE}/api/companies/add`, {
        companyName,
        companyCode,
      });

      setMessage(res.data.message || "Company added");
      setCompanyName("");
      setCompanyCode("");
      loadCompanies();
    } catch (error) {
      setMessage(error.response?.data?.message || "Failed to add company");
    }
  };

  const startEdit = (company) => {
    setEditingId(company._id);
    setEditName(company.companyName || "");
    setEditCode(company.companyCode || company.pfCode || "");
    setMessage("");
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName("");
    setEditCode("");
  };

  const saveCompanyEdit = async (e, id, openAfterSave = false) => {
    e.preventDefault();
    setSavingEdit(true);

    const payload = {
      companyName: editName.trim(),
      companyCode: editCode.trim(),
      pfCode: editCode.trim(),
    };

    try {
      const res = await axios.put(`${API_BASE}/api/companies/${id}`, payload);
      const updated = res.data?.company || res.data || { _id: id, ...payload };

      setCompanies((prev) =>
        prev.map((item) => (item._id === id ? { ...item, ...updated } : item))
      );
      setMessage(res.data?.message || "Company PF / code updated");
      setEditingId(null);

      if (openAfterSave && typeof onOpenCompanyDashboard === "function") {
        onOpenCompanyDashboard({ ...updated, _id: id });
      }
    } catch (error) {
      setMessage(error.response?.data?.message || "Failed to update company");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleOpenDashboard = (company) => {
    if (typeof onOpenCompanyDashboard === "function") {
      onOpenCompanyDashboard(company);
    } else {
      setMessage(
        `Selected ${company.companyName} — wire onOpenCompanyDashboard in SuperAdminDashboard to switch views.`
      );
    }
  };

  const deleteAllCompanies = async () => {
    const confirmDelete = window.confirm(
      "Are you sure you want to delete all companies?"
    );

    if (!confirmDelete) return;

    try {
      const res = await axios.delete(`${API_BASE}/api/companies/delete-all`);

      setMessage(res.data.message);
      setCompanies([]);
    } catch (error) {
      console.log("Delete Error:", error.response?.data || error.message);
      setMessage("Failed to delete companies");
    }
  };

  return (
    <div style={{ padding: "30px" }}>
      <h2>Company List</h2>

      {message && (
        <p
          style={{
            color: message.toLowerCase().includes("failed") ? "red" : "green",
            marginBottom: "14px",
          }}
        >
          {message}
        </p>
      )}

      <form onSubmit={addCompany} style={{ marginBottom: "20px" }}>
        <input
          type="text"
          placeholder="Company Name"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          style={{ padding: "12px", marginRight: "10px", width: "250px" }}
        />

        <input
          type="text"
          placeholder="Company / PF Code"
          value={companyCode}
          onChange={(e) => setCompanyCode(e.target.value)}
          style={{ padding: "12px", marginRight: "10px", width: "200px" }}
        />

        <button
          type="submit"
          style={{
            padding: "12px 20px",
            background: "#0b1f4d",
            color: "white",
            border: "none",
            borderRadius: "6px",
            marginRight: "10px",
            cursor: "pointer",
          }}
        >
          Add Company
        </button>

        <button
          type="button"
          onClick={deleteAllCompanies}
          style={{
            padding: "12px 20px",
            background: "red",
            color: "white",
            border: "none",
            borderRadius: "6px",
            cursor: "pointer",
          }}
        >
          Delete All Companies
        </button>
      </form>

      {editingId && (
        <form
          onSubmit={(e) => saveCompanyEdit(e, editingId, false)}
          style={{
            marginBottom: "20px",
            padding: "16px",
            border: "1px solid #d1d5db",
            borderRadius: "8px",
            background: "#f9fafb",
          }}
        >
          <h3 style={{ marginTop: 0, marginBottom: "12px" }}>
            Edit Company Details
          </h3>

          <input
            type="text"
            placeholder="Company Name"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
            style={{ padding: "10px", marginRight: "10px", width: "240px" }}
          />

          <input
            type="text"
            placeholder="PF / Company Code"
            value={editCode}
            onChange={(e) => setEditCode(e.target.value)}
            required
            style={{ padding: "10px", marginRight: "10px", width: "220px" }}
          />

          <button
            type="submit"
            disabled={savingEdit}
            style={{
              padding: "10px 16px",
              background: "#0b1f4d",
              color: "white",
              border: "none",
              borderRadius: "6px",
              marginRight: "8px",
              cursor: "pointer",
            }}
          >
            {savingEdit ? "Saving..." : "Save Changes"}
          </button>

          <button
            type="button"
            disabled={savingEdit}
            onClick={(e) => saveCompanyEdit(e, editingId, true)}
            style={{
              padding: "10px 16px",
              background: "#111827",
              color: "white",
              border: "none",
              borderRadius: "6px",
              marginRight: "8px",
              cursor: "pointer",
            }}
          >
            Save & Open Dashboard
          </button>

          <button
            type="button"
            onClick={cancelEdit}
            style={{
              padding: "10px 14px",
              background: "white",
              color: "#374151",
              border: "1px solid #d1d5db",
              borderRadius: "6px",
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
        </form>
      )}

      <table border="1" cellPadding="12" width="100%">
        <thead>
          <tr>
            <th>Company Name</th>
            <th>PF / Company Code</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          {companies.length > 0 ? (
            companies.map((company) => (
              <tr key={company._id}>
                <td>{company.companyName}</td>
                <td>{company.companyCode || company.pfCode}</td>
                <td>
                  <button
                    type="button"
                    onClick={() => startEdit(company)}
                    style={{
                      padding: "6px 12px",
                      marginRight: "8px",
                      cursor: "pointer",
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenDashboard(company)}
                    style={{
                      padding: "6px 12px",
                      background: "#111827",
                      color: "white",
                      border: "none",
                      borderRadius: "4px",
                      cursor: "pointer",
                    }}
                  >
                    Open Dashboard
                  </button>
                </td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan="3">No companies found</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default CompanyList;