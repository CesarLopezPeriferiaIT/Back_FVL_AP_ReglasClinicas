-- SOLO LOCAL (Docker). Crea las tablas de parámetros versionados de FVL si no existen, con la misma
-- definición del DDL institucional (General_creacion_base_datos.sql). En dev, qas y prd las crea FVL.
-- mat_auditoria se crea sin la llave foránea a mat_visita, porque esa tabla no existe en local.
SET XACT_ABORT ON;
IF DB_NAME() <> N'BD_CONTROL_PRENATAL'
    THROW 51000, 'Aplique el script sobre BD_CONTROL_PRENATAL.', 1;
IF OBJECT_ID(N'dbo.usuario', N'U') IS NULL
    THROW 51001, 'Aplique primero el esquema de LOGIN (dbo.usuario).', 1;

BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.mat_parametro_version', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[mat_parametro_version] (
        [id] uniqueidentifier NOT NULL,
        [app] char(3) NOT NULL,
        [version] nvarchar(40) NOT NULL,
        [aprobador_id] uniqueidentifier NULL,
        [aprobado_en] datetimeoffset(3) NULL,
        [vigente_desde] datetimeoffset(3) NULL,
        [huella] binary(32) NULL,
        [fuente] nvarchar(350) NOT NULL,
        CONSTRAINT [PK_mat_parametro_version] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [UQ_mat_parametro_version_1] UNIQUE NONCLUSTERED ([app], [version]),
        CONSTRAINT [UQ_mat_parametro_version_2] UNIQUE NONCLUSTERED ([id], [app]),
        CONSTRAINT [FK_mat_parametro_version_1] FOREIGN KEY ([aprobador_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [CK_mat_parametro_version_1] CHECK (app IN ('AP', 'CPN', 'HPP')),
        CONSTRAINT [CK_mat_parametro_version_2] CHECK ((aprobador_id IS NULL AND aprobado_en IS NULL AND vigente_desde IS NULL AND huella IS NULL) OR (aprobador_id IS NOT NULL AND aprobado_en IS NOT NULL AND vigente_desde IS NOT NULL AND huella IS NOT NULL AND vigente_desde >= aprobado_en))
    );
    CREATE UNIQUE NONCLUSTERED INDEX [UX_mat_parametro_version_1] ON [dbo].[mat_parametro_version] ([app], [vigente_desde]) WHERE vigente_desde IS NOT NULL;
END;

IF OBJECT_ID(N'dbo.mat_parametro_valor', N'U') IS NULL
    CREATE TABLE [dbo].[mat_parametro_valor] (
        [version_id] uniqueidentifier NOT NULL,
        [codigo] varchar(100) NOT NULL,
        [numero] decimal(18,6) NULL,
        [texto] nvarchar(350) NULL,
        [unidad] nvarchar(30) NULL,
        [referencia] nvarchar(250) NOT NULL,
        CONSTRAINT [PK_mat_parametro_valor] PRIMARY KEY CLUSTERED ([version_id], [codigo]),
        CONSTRAINT [FK_mat_parametro_valor_1] FOREIGN KEY ([version_id]) REFERENCES [dbo].[mat_parametro_version] ([id]),
        CONSTRAINT [CK_mat_parametro_valor_1] CHECK ((numero IS NULL AND texto IS NOT NULL) OR (numero IS NOT NULL AND texto IS NULL))
    );

IF OBJECT_ID(N'dbo.mat_auditoria', N'U') IS NULL
    CREATE TABLE [dbo].[mat_auditoria] (
        [id] bigint IDENTITY(1,1) NOT NULL,
        [app] char(3) NOT NULL,
        [usuario_id] uniqueidentifier NULL,
        [visita_id] uniqueidentifier NULL,
        [ocurrido_en] datetimeoffset(3) NOT NULL,
        [recibido_en] datetime2(3) NOT NULL CONSTRAINT [DF_mat_auditoria_recibido_en] DEFAULT (sysutcdatetime()),
        [accion] varchar(40) NOT NULL,
        [objeto_tipo] varchar(40) NOT NULL,
        [objeto_id] uniqueidentifier NULL,
        [exito] bit NOT NULL,
        [correlacion_id] uniqueidentifier NULL,
        CONSTRAINT [PK_mat_auditoria] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [FK_mat_auditoria_1] FOREIGN KEY ([usuario_id]) REFERENCES [dbo].[usuario] ([uuid]),
        CONSTRAINT [CK_mat_auditoria_1] CHECK (app IN ('AP', 'CPN', 'HPP'))
    );

COMMIT;
