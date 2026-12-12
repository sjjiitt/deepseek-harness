package 'SatelliteInternetDemo' {
  part 'LeoConstellation' {
    doc /* 卫星互联网演示星座。数量为示例假设，不代表覆盖分析结论。 */
    attribute 'satelliteCount' = 48;
  }
  part 'LeoSatellite' {
    doc /* 低轨卫星候选设计，轨道高度为待确认示例假设。 */
    attribute 'orbitAltitudeKm' = 550;
  }
  part 'GroundStationAlpha' {
    doc /* 接入站候选设计，站址分集尚待分析。 */
    attribute 'site' = "DemonstrationSiteA";
  }
  part 'NetworkGateway' {
    doc /* 连接地面网络的网关，容量为演示假设。 */
    attribute 'capacityGbps' = 10;
  }
  part 'FixedUserTerminal' {
    doc /* 固定用户终端示例。 */
    attribute 'mobility' = "fixed";
  }
  part 'SpaceGroundLink' {
    doc /* 星地链路候选设计。指标均为未获批准的示例目标，尚无性能验证证据。 */
    attribute 'availabilityTarget' = 0.995;
    attribute 'latencyBudgetMs' = 80;
  }
  requirement 'LinkAvailabilityRequirement' {
    doc /* 演示假设：星地链路月度可用性目标为 99.5%，待确认。此描述不构成可执行约束或验证通过结论。 */
    attribute 'assumptionStatus' = "unapproved-demo-assumption";
    attribute 'priority' = "high";
  }
  requirement 'EndToEndLatencyRequirement' {
    doc /* 演示假设：端到端往返时延预算为 80 ms，待确认。需另行完成分析与测量。 */
    attribute 'assumptionStatus' = "unapproved-demo-assumption";
    attribute 'priority' = "high";
  }
  dependency from 'LeoConstellation' to 'LeoSatellite';
  dependency from 'SpaceGroundLink' to 'LeoSatellite';
  dependency from 'SpaceGroundLink' to 'GroundStationAlpha';
  dependency from 'GroundStationAlpha' to 'NetworkGateway';
  dependency from 'FixedUserTerminal' to 'SpaceGroundLink';
  satisfy 'LinkAvailabilityRequirement' by 'SpaceGroundLink';
  satisfy 'EndToEndLatencyRequirement' by 'SpaceGroundLink';
}
