import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type Sequelize,
} from "sequelize";
import type { Criticality } from "../store/ops-store.js";

export class ServiceModel extends Model<
  InferAttributes<ServiceModel>,
  InferCreationAttributes<ServiceModel>
> {
  declare id: string;
  declare name: string;
  declare criticality: Criticality;
  declare createdAt: Date;
  declare updatedAt: Date;

  static initModel(sequelize: Sequelize): typeof ServiceModel {
    ServiceModel.init(
      {
        id: {
          type: DataTypes.STRING(64),
          primaryKey: true,
          allowNull: false,
        },
        name: {
          type: DataTypes.STRING(120),
          allowNull: false,
          unique: true,
        },
        criticality: {
          type: DataTypes.ENUM("low", "medium", "high", "critical"),
          allowNull: false,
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
        tableName: "services",
        modelName: "Service",
        timestamps: false,
      },
    );

    return ServiceModel;
  }
}
