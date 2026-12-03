import { Sequelize } from "sequelize";
import { DatabaseConfigError } from "../agents/errors.js";
import { AlertModel } from "./alert.js";
import { IncidentModel } from "./incident.js";
import { ServiceModel } from "./service.js";

export interface DatabaseModels {
  sequelize: Sequelize;
  Service: typeof ServiceModel;
  Alert: typeof AlertModel;
  Incident: typeof IncidentModel;
}

export function createSequelize(databaseUrl: string | undefined = process.env.DATABASE_URL): Sequelize {
  if (!databaseUrl || databaseUrl.trim().length === 0) {
    throw new DatabaseConfigError(
      "DATABASE_URL é obrigatória para o seed. Exporte a variável no shell; o comando não lê .env.",
    );
  }

  return new Sequelize(databaseUrl, {
    dialect: "postgres",
    logging: false,
  });
}

export function initModels(sequelize: Sequelize): DatabaseModels {
  ServiceModel.initModel(sequelize);
  AlertModel.initModel(sequelize);
  IncidentModel.initModel(sequelize);

  ServiceModel.hasMany(AlertModel, { foreignKey: "serviceId", as: "alerts" });
  AlertModel.belongsTo(ServiceModel, { foreignKey: "serviceId", as: "service" });

  ServiceModel.hasMany(IncidentModel, { foreignKey: "serviceId", as: "incidents" });
  IncidentModel.belongsTo(ServiceModel, { foreignKey: "serviceId", as: "service" });

  return {
    sequelize,
    Service: ServiceModel,
    Alert: AlertModel,
    Incident: IncidentModel,
  };
}

export function createDatabase(
  databaseUrl: string | undefined = process.env.DATABASE_URL,
): DatabaseModels {
  return initModels(createSequelize(databaseUrl));
}
