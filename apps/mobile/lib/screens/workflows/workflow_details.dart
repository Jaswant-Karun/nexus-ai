import 'package:flutter/material.dart';
import 'workflow_execution.dart';

class WorkflowDetailsScreen extends StatelessWidget {
  final String executionId;
  final String title;

  const WorkflowDetailsScreen({
    super.key,
    required this.executionId,
    this.title = 'Workflow Details',
  });

  @override
  Widget build(BuildContext context) {
    return WorkflowExecutionScreen(executionId: executionId);
  }
}
