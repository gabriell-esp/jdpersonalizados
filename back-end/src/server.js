const express = require("express");
const cors = require("cors");
const path = require("path");
require("dotenv").config();


const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const productRoutes = require("./routes/productRoutes");
const orderRoutes = require("./routes/orderRoutes");
const invoiceRoutes = require("./routes/invoiceRoutes");
const emailConfigRoutes = require("./routes/emailConfigRoutes");
const ncmRoutes = require("./routes/ncmRoutes");
const marketingConfigRoutes = require("./routes/marketingConfigRoutes");
const companyConfigRoutes = require("./routes/companyConfigRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const taxRoutes = require("./routes/taxRoutes");
const integrationRoutes = require("./routes/integrationRoutes");

const app = express();

app.use(cors());
app.use(express.json());
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

app.use("/auth", authRoutes);
app.use("/users", userRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/ncm", ncmRoutes);
app.use("/api/marketing-config", marketingConfigRoutes);
app.use("/api/company-config", companyConfigRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/taxes", taxRoutes);
app.use("/api/integrations", integrationRoutes);
app.use("/email-config", emailConfigRoutes);

const PORT = process.env.PORT || 3333;

app.listen(PORT, (error) => {
  if (error) {
    console.error(`Erro ao iniciar servidor na porta ${PORT}:`, error.message);
    process.exit(1);
  }

  console.log(`Servidor rodando na porta ${PORT}`);
});
