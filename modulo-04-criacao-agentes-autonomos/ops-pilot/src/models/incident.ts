import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type Sequelize,
} from "sequelize";
import type { Criticality, IncidentStatus } from "../store/ops-store.js";

export class IncidentModel extends Model<
  InferAttributes<IncidentModel>,
  InferCreationAttributes<IncidentModel>
> {
  declare id: string;
  declare title: string;
  declare serviceId: string;
  declare severity: Criticality;
  declare status: IncidentStatus;
  declare openedAt: Date;
  declare resolvedAt: Date | null;
  declare createdAt: Date;
  declare updatedAt: Date;

  static initModel(sequelize: Sequelize): typeof IncidentModel {
    IncidentModel.init(
      {
        id: {
          type: DataTypes.STRING(64),
          primaryKey: true,
          allowNull: false,
        },
        title: {
          type: DataTypes.STRING(200),
          allowNull: false,
        },
        serviceId: {
          type: DataTypes.STRING(64),
          allowNull: false,
          references: { model: "services", key: "id" },
        },
        severity: {
          type: DataTypes.ENUM("low", "medium", "high", "critical"),
          allowNull: false,
        },
        status: {
          type: DataTypes.ENUM("open", "resolved"),
          allowNull: false,
        },
        openedAt: {
          type: DataTypes.DATE,
          allowNull: false,
        },
        resolvedAt: {
          type: DataTypes.DATE,
          allowNull: true,
        },
        createdAt: {
          type: DataTypes.DATE,
          allowNull: false,
        },
        updatedAt: {
          type: DataTypes.DATE,
          allowNull: false,
        },
      },
      {
        sequelize,
        tableName: "incidents",
        modelName: "Incident",
        timestamps: false,
        indexes: [{ fields: ["status"] }, { fields: ["serviceId"] }],
      },
    );

    return IncidentModel;
  }
}
