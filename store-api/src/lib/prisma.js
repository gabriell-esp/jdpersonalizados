const { PrismaClient } = require("../../node_modules/.prisma/store-client");

const prisma = new PrismaClient();

module.exports = prisma;
